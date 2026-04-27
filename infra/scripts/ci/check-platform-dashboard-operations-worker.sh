#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
TMP_MANIFEST="$(mktemp)"
trap 'rm -f "$TMP_MANIFEST"' EXIT

kubectl kustomize "$ROOT_DIR/infra/k3s/projects/platform-dashboard" > "$TMP_MANIFEST"

required_markers=(
  "kind: Deployment"
  "name: paas-control-plane-operations-worker"
  "app.kubernetes.io/component: operations-worker"
  "replicas: 2"
  "type: Recreate"
  "image: ghcr.io/lamallamadel/paas-control-plane:dev"
  "operations-worker.py"
  "PAAS_WORKER_ID"
  "paas-dashboard-postgres-secret"
  "PAAS_OPERATION_STORE_TABLE"
  "PAAS_OPERATION_STORE_BACKEND"
  "PAAS_OPERATIONS_DIR: /operations"
  "PAAS_DASHBOARD_OPERATION_EXECUTION: async"
  "name: platform-dashboard-runtime-control-plane-src"
  "name: platform-dashboard-runtime-control-plane-scripts"
  "mountPath: /runtime-src/control-plane-src"
  "mountPath: /runtime-src/control-plane-scripts"
  "mountPath: /platform"
  "kind: PersistentVolumeClaim"
  "name: platform-dashboard-operations"
  "claimName: platform-dashboard-operations"
)

for marker in "${required_markers[@]}"; do
  if ! grep -Fq "$marker" "$TMP_MANIFEST"; then
    echo "ERROR: missing rendered platform-dashboard worker marker: $marker" >&2
    exit 1
  fi
done

echo "OK platform-dashboard operations worker async manifest"
