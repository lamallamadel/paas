#!/usr/bin/env bash
# Restores a backup in the PostgreSQL of the platform or of a project, or in the volumes of an app.
set -euo pipefail

usage() {
  cat >&2 <<'TXT'
usage: restore.sh platform|<project> [--app <app>] --list
       restore.sh platform|<project> [--app <app>] --key <private-key-file> [--backup <name from --list>] [--file <local file>] [--replace]

Without --backup or --file, restores the last backup. A database that holds tables is only
replaced with --replace, and is kept in the server under the name before_<date>_<number>.

With --app, restores the volumes of this app, which is stopped meanwhile. Files that are
already there are only replaced with --replace, and are kept in the volume under .before_<date>.
TXT
  exit 2
}

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/backup/common.sh

[[ $# -ge 2 && "$1" != -* ]] || usage
TARGET="$1"; shift
APP="" KEY="" BACKUP="" FILE="" REPLACE="" LIST=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --app) APP="${2:?}"; shift 2 ;;
    --key) KEY="${2:?}"; shift 2 ;;
    --backup) BACKUP="${2:?}"; shift 2 ;;
    --file) FILE="${2:?}"; shift 2 ;;
    --replace) REPLACE=--replace; shift ;;
    --list) LIST=true; shift ;;
    *) usage ;;
  esac
done
[[ "$TARGET" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] || usage

if [[ -n "$APP" ]]; then
  [[ "$TARGET" != platform && "$APP" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] || usage
  NAME="project-$TARGET.$APP" NAMESPACE="project-$TARGET"
elif [[ "$TARGET" == platform ]]; then
  NAME=platform NAMESPACE=platform-shared HOST=postgres SECRET=postgres-secret PULL='"imagePullSecrets": [{"name": "ghcr-pull-secret"}],'
else
  NAME="project-$TARGET" NAMESPACE="project-$TARGET" HOST="$TARGET-postgres" SECRET="$TARGET-db-credentials" PULL=""
fi

if [[ "$LIST" == true ]]; then
  list_backups "$NAME"
  exit
fi

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
[[ -f "$KEY" ]] || { echo "ERROR: --key must be the file of the private key" >&2; exit 1; }
source infra/scripts/deploy/environment.sh
require_environment "$KUBECONFIG"

WORK="$(mktemp -d)"
POD="$([[ -n "$APP" ]] && echo files || echo postgres)-restore-$(date +%s)" REPLICAS=""
finish() {
  rm -rf "$WORK"
  kubectl -n "$NAMESPACE" delete pod "$POD" --ignore-not-found --wait=false >/dev/null
  [[ -z "$REPLICAS" ]] || kubectl -n "$NAMESPACE" scale "deployment/$APP" --replicas="$REPLICAS"
}
trap finish EXIT
if [[ -z "$FILE" ]]; then
  FILE="$WORK/backup.tar.age"
  fetch_backup "$NAME" "$BACKUP" "$FILE"
fi

echo "==> Restoring in $NAMESPACE ($PAAS_ENV)"
if [[ -n "$APP" ]]; then
  # Same image, user and volumes as the job that saves them.
  kubectl -n "$NAMESPACE" get cronjobs -l "app.kubernetes.io/component=backup,paas.dev/app=$APP" -o json > "$WORK/jobs.json"
  python3 - "$WORK/jobs.json" "$POD" "$NAMESPACE" "$BACKUP_IMAGE" > "$WORK/pod.json" <<'PY'
import json, sys
path, name, namespace, image = sys.argv[1:]
jobs = json.load(open(path))["items"]
if len(jobs) != 1:
    sys.exit("ERROR: this app has no volume to restore in this cluster. Deploy its project first.")
spec = jobs[0]["spec"]["jobTemplate"]["spec"]["template"]["spec"]
spec["activeDeadlineSeconds"] = 14400
container = spec["containers"][0]
container.update(name="restore", image=image, command=["sleep", "14400"])
for key in ("env", "envFrom"):
    container.pop(key, None)
print(json.dumps({"apiVersion": "v1", "kind": "Pod", "spec": spec, "metadata": {
    "name": name, "namespace": namespace, "labels": {"app.kubernetes.io/name": "files-restore"}}}))
PY
  REPLICAS="$(kubectl -n "$NAMESPACE" get "deployment/$APP" -o jsonpath='{.spec.replicas}')"
  kubectl -n "$NAMESPACE" scale "deployment/$APP" --replicas=0
  for _ in $(seq 90); do
    [[ -n "$(kubectl -n "$NAMESPACE" get pods -l "app.kubernetes.io/name=$APP" -o name)" ]] || break
    sleep 2
  done
  [[ -z "$(kubectl -n "$NAMESPACE" get pods -l "app.kubernetes.io/name=$APP" -o name)" ]] \
    || { echo "ERROR: $APP does not stop. Nothing was changed." >&2; exit 1; }
  kubectl create -f "$WORK/pod.json" >/dev/null
  kubectl -n "$NAMESPACE" wait --for=condition=Ready "pod/$POD" --timeout=120s >/dev/null
  decrypt "$KEY" "$FILE" | kubectl -n "$NAMESPACE" exec -i "$POD" -- paas-restore-files $REPLACE
  exit
fi
kubectl create -f - >/dev/null <<JSON
{"apiVersion": "v1", "kind": "Pod",
 "metadata": {"name": "$POD", "namespace": "$NAMESPACE", "labels": {"app.kubernetes.io/name": "postgres-restore"}},
 "spec": {"restartPolicy": "Never", "activeDeadlineSeconds": 14400, "automountServiceAccountToken": false, $PULL
  "securityContext": {"runAsNonRoot": true, "runAsUser": 70, "runAsGroup": 70, "fsGroup": 70, "seccompProfile": {"type": "RuntimeDefault"}},
  "containers": [{"name": "restore", "image": "$BACKUP_IMAGE", "imagePullPolicy": "IfNotPresent", "command": ["sleep", "14400"],
   "env": [{"name": "PGHOST", "value": "$HOST"}], "envFrom": [{"secretRef": {"name": "$SECRET"}}],
   "resources": {"requests": {"cpu": "50m", "memory": "64Mi"}, "limits": {"cpu": "500m", "memory": "256Mi"}},
   "volumeMounts": [{"name": "tmp", "mountPath": "/tmp"}],
   "securityContext": {"allowPrivilegeEscalation": false, "readOnlyRootFilesystem": true, "capabilities": {"drop": ["ALL"]}}}],
  "volumes": [{"name": "tmp", "emptyDir": {}}]}}
JSON
kubectl -n "$NAMESPACE" wait --for=condition=Ready "pod/$POD" --timeout=120s >/dev/null
decrypt "$KEY" "$FILE" | kubectl -n "$NAMESPACE" exec -i "$POD" -- paas-restore $REPLACE
