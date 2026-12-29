#!/usr/bin/env bash
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <backup-directory>" >&2
  exit 1
fi

BACKUP_DIR="$1"

if [[ ! -d "$BACKUP_DIR" ]]; then
  echo "ERROR: backup directory not found: $BACKUP_DIR" >&2
  exit 1
fi

NS="platform-shared"
SVC="object-storage"
SECRET="object-storage-secret"

USER="$(kubectl get secret -n "$NS" "$SECRET" -o jsonpath='{.data.MINIO_ROOT_USER}' | base64 -d)"
PASS="$(kubectl get secret -n "$NS" "$SECRET" -o jsonpath='{.data.MINIO_ROOT_PASSWORD}' | base64 -d)"

kubectl rollout restart deployment/object-storage -n "$NS"
kubectl rollout status deployment/object-storage -n "$NS" --timeout=180s

kubectl port-forward -n "$NS" svc/"$SVC" 9000:9000 >/tmp/object-storage-portforward.log 2>&1 &
PF_PID=$!
trap 'kill $PF_PID >/dev/null 2>&1 || true' EXIT

READY=0
for i in $(seq 1 20); do
  if mc alias set local http://127.0.0.1:9000 "$USER" "$PASS" >/tmp/mc-alias.log 2>&1; then
    READY=1
    break
  fi
  sleep 1
done

if [[ "$READY" -ne 1 ]]; then
  cat /tmp/mc-alias.log >&2 || true
  echo "ERROR: object-storage endpoint not ready for restore" >&2
  exit 1
fi

mc mirror "$BACKUP_DIR" local

echo "Restore completed from: $BACKUP_DIR"
