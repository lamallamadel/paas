#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

KUBECONFIG_PATH="${1:-$ROOT_DIR/.kube/paas-dev-k3s.yaml}"

if [[ ! -f "$KUBECONFIG_PATH" ]]; then
  echo "ERROR: kubeconfig not found: $KUBECONFIG_PATH" >&2
  exit 1
fi

echo "==> APPLY ALL"
bash infra/scripts/deploy/apply-all-projects.sh "$KUBECONFIG_PATH"

echo
echo "==> VALIDATE ALL"
bash infra/scripts/deploy/validate-all-projects.sh "$KUBECONFIG_PATH"

echo
echo "OK: dev reconcile completed."
