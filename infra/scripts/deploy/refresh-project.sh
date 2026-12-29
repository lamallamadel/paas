#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

if [[ $# -lt 1 ]]; then
  echo "Usage: bash infra/scripts/deploy/refresh-project.sh <project-dir-name> [kubeconfig-path]" >&2
  echo "  Apply manifests then rollout restart all deployments in the project namespace." >&2
  exit 1
fi

PROJECT_NAME="$1"
KUBECONFIG_PATH="${2:-${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}}"

# Apply manifests via existing script
bash "$ROOT_DIR/infra/scripts/deploy/apply-project.sh" "$PROJECT_NAME" "$KUBECONFIG_PATH"

# Rollout restart all deployments in the namespace
NS="$PROJECT_NAME"
DEPLOYMENTS="$(KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NS" get deploy -o name 2>/dev/null || true)"

if [[ -z "$DEPLOYMENTS" ]]; then
  echo "==> No deployments found in namespace $NS — skipping rollout restart"
  exit 0
fi

echo
echo "==> Restarting deployments in $NS"
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NS" rollout restart $DEPLOYMENTS

for dep in $DEPLOYMENTS; do
  echo "==> Waiting for $dep"
  KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NS" rollout status "$dep" --timeout=120s
done

echo
echo "==> Refresh complete for $PROJECT_NAME"
