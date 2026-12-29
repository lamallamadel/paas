#!/usr/bin/env bash
# Restores a backup in the PostgreSQL of the platform or of a project.
set -euo pipefail

usage() {
  cat >&2 <<'TXT'
usage: restore.sh platform|<project> --list
       restore.sh platform|<project> --key <private-key-file> [--backup <name from --list>] [--file <local file>] [--replace]

Without --backup or --file, restores the last backup. A database that holds tables is only
replaced with --replace, and is kept in the server under the name before_<date>_<number>.
TXT
  exit 2
}

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/backup/common.sh

[[ $# -ge 2 && "$1" != -* ]] || usage
TARGET="$1"; shift
KEY="" BACKUP="" FILE="" REPLACE="" LIST=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --key) KEY="${2:?}"; shift 2 ;;
    --backup) BACKUP="${2:?}"; shift 2 ;;
    --file) FILE="${2:?}"; shift 2 ;;
    --replace) REPLACE=--replace; shift ;;
    --list) LIST=true; shift ;;
    *) usage ;;
  esac
done
[[ "$TARGET" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] || usage

if [[ "$TARGET" == platform ]]; then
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
POD="postgres-restore-$(date +%s)"
trap 'rm -rf "$WORK"; kubectl -n "$NAMESPACE" delete pod "$POD" --ignore-not-found --wait=false >/dev/null' EXIT
if [[ -z "$FILE" ]]; then
  FILE="$WORK/backup.tar.age"
  fetch_backup "$NAME" "$BACKUP" "$FILE"
fi

echo "==> Restoring in $NAMESPACE ($PAAS_ENV)"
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
