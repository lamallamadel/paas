#!/usr/bin/env bash
# On the throwaway dev cluster, after the browser tests: runs the real backup jobs of the platform
# and of the project "e2e", then loses data and restores it. The storage is a temporary pod.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/deploy/environment.sh
require_environment "${KUBECONFIG:?}"
[[ "$PAAS_ENV" == dev ]] || { echo "ERROR: only for the dev cluster" >&2; exit 1; }

export BACKUP_IMAGE=ghcr.io/lamallamadel/paas-backup:dev
STORAGE=platform-shared
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
docker run --rm "$BACKUP_IMAGE" age-keygen > "$WORK/key" 2>/dev/null
RECIPIENT="$(sed -n 's/^# public key: //p' "$WORK/key")"

kubectl -n "$STORAGE" create configmap fake-s3 --from-file=infra/scripts/ci/fake-s3.py --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata: {name: fake-s3, namespace: platform-shared, labels: {app.kubernetes.io/name: fake-s3}}
spec:
  containers:
    - name: s3
      image: ghcr.io/lamallamadel/paas-control-plane:dev
      imagePullPolicy: IfNotPresent
      command: [python3, /code/fake-s3.py, /tmp/data, "8000"]
      volumeMounts: [{name: code, mountPath: /code}]
  volumes: [{name: code, configMap: {name: fake-s3}}]
---
apiVersion: v1
kind: Service
metadata: {name: fake-s3, namespace: platform-shared}
spec: {selector: {app.kubernetes.io/name: fake-s3}, ports: [{port: 8000}]}
---
# The real policies only open HTTPS to the Internet.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: test-storage-ingress, namespace: platform-shared}
spec:
  podSelector: {matchLabels: {app.kubernetes.io/name: fake-s3}}
  policyTypes: [Ingress]
  ingress: [{from: [{namespaceSelector: {}, podSelector: {matchLabels: {app.kubernetes.io/name: postgres-backup}}}]}]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: test-storage-egress, namespace: project-e2e}
spec:
  podSelector: {matchLabels: {app.kubernetes.io/name: postgres-backup}}
  policyTypes: [Egress]
  egress: [{to: [{namespaceSelector: {}, podSelector: {matchLabels: {app.kubernetes.io/name: fake-s3}}}]}]
YAML
kubectl -n "$STORAGE" wait --for=condition=Ready pod/fake-s3 --timeout=90s

for namespace in platform-shared project-e2e; do
  kubectl -n "$namespace" create secret generic paas-backup-storage --dry-run=client -o yaml \
    --from-literal=BACKUP_S3_ENDPOINT=http://fake-s3.platform-shared.svc.cluster.local:8000 \
    --from-literal=BACKUP_S3_REGION=gra --from-literal=BACKUP_S3_BUCKET=backups \
    --from-literal=BACKUP_S3_ACCESS_KEY_ID=test --from-literal=BACKUP_S3_SECRET_ACCESS_KEY=test \
    --from-literal=BACKUP_AGE_RECIPIENT="$RECIPIENT" | kubectl apply -f -
done

save() { # namespace, cronjob, file
  kubectl -n "$1" delete job backup-now --ignore-not-found
  # Without its owner: the CronJob deletes its finished jobs at once, and their log with them.
  kubectl -n "$1" create job backup-now --from="cronjob/$2" --dry-run=client -o json \
    | python3 -c 'import json, sys; job = json.load(sys.stdin); job["metadata"].pop("ownerReferences", None); print(json.dumps(job))' \
    | kubectl create -f -
  local state=""
  for _ in $(seq 90); do
    state="$(kubectl -n "$1" get job backup-now -o jsonpath='{.status.conditions[?(@.status=="True")].type}')"
    [[ "$state" != *Complete* && "$state" != *Failed* ]] || break
    sleep 2
  done
  [[ "$state" == *Complete* ]] || { kubectl -n "$1" describe job backup-now; kubectl -n "$1" logs job/backup-now; exit 1; }
  local path
  path="$(kubectl -n "$1" logs job/backup-now | sed -n 's/^sent \([^ ]*daily[^ ]*\) .*/\1/p')"
  kubectl -n "$STORAGE" exec fake-s3 -- cat "/tmp/data/backups/$path" > "$3"
}

# Kubernetes starts this one, while the rest is checked: the dashboard relies on its last success.
schedule="$(kubectl -n platform-shared get cronjob postgres-backup -o jsonpath='{.spec.schedule}')"
kubectl -n platform-shared patch cronjob postgres-backup -p '{"spec": {"schedule": "* * * * *"}}'

echo "==> Project database: a table is lost, then restored"
sql() { kubectl -n project-e2e exec e2e-postgres-0 -- psql -XAtq -v ON_ERROR_STOP=1 -U app -d app -c "$1"; }
sql "CREATE TABLE IF NOT EXISTS kept (v text); TRUNCATE kept; INSERT INTO kept VALUES ('precious')"
save project-e2e e2e-postgres-backup "$WORK/project"
sql "DROP TABLE kept; CREATE TABLE newer (v int)"
if bash infra/scripts/backup/restore.sh e2e --key "$WORK/key" --file "$WORK/project" 2>&1 | tee "$WORK/refusal"; then
  echo "ERROR: a database that holds data was replaced without --replace" >&2; exit 1
fi
grep -q 'is not empty' "$WORK/refusal"
bash infra/scripts/backup/restore.sh e2e --key "$WORK/key" --file "$WORK/project" --replace
[[ "$(sql "SELECT v FROM kept")" == precious ]] || { echo "ERROR: the data was not restored" >&2; exit 1; }

echo "==> Platform database: restored in a temporary server"
save platform-shared postgres-backup "$WORK/platform"
bash infra/scripts/backup/restore-drill.sh platform --key "$WORK/key" --file "$WORK/platform" | tee "$WORK/drill"
grep -Eq '^app: [0-9]{2,} tables' "$WORK/drill" || { echo "ERROR: the tables of Keycloak are missing" >&2; exit 1; }

echo "==> Scheduled backup"
for _ in $(seq 60); do
  success="$(kubectl -n platform-shared get cronjob postgres-backup -o jsonpath='{.status.lastSuccessfulTime}')"
  [[ -z "$success" ]] || break
  sleep 2
done
kubectl -n platform-shared patch cronjob postgres-backup -p "{\"spec\": {\"schedule\": \"$schedule\"}}"
[[ -n "$success" ]] || { echo "ERROR: Kubernetes reports no successful backup" >&2; exit 1; }
echo "OK: databases are saved and can be restored"
