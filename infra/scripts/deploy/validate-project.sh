#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

if [[ $# -lt 1 ]]; then
  echo "Usage: bash infra/scripts/deploy/validate-project.sh <project-dir-name> [kubeconfig-path]" >&2
  exit 1
fi

PROJECT_NAME="$1"
KUBECONFIG_PATH="${2:-$ROOT_DIR/.kube/paas-dev-k3s.yaml}"
PROJECT_DIR="infra/k3s/projects/${PROJECT_NAME}"

if [[ ! -d "$PROJECT_DIR" ]]; then
  echo "ERROR: project directory not found: $PROJECT_DIR" >&2
  exit 1
fi

if [[ ! -f "$KUBECONFIG_PATH" ]]; then
  echo "ERROR: kubeconfig not found: $KUBECONFIG_PATH" >&2
  exit 1
fi

if [[ ! -f "$PROJECT_DIR/namespace.yaml" ]]; then
  echo "ERROR: missing namespace.yaml in $PROJECT_DIR" >&2
  exit 1
fi

NAMESPACE="$(python3 - <<PY
from pathlib import Path
import yaml
p = Path(r"$PROJECT_DIR/namespace.yaml")
doc = yaml.safe_load(p.read_text())
print(doc["metadata"]["name"])
PY
)"

echo "==> Validating project $PROJECT_NAME in namespace $NAMESPACE"

echo
echo "===== NAMESPACE ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl get ns "$NAMESPACE" -o name

echo
echo "===== ALL RESOURCES ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get all

echo
echo "===== INGRESS ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get ingress || true

echo
echo "===== PVC ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get pvc || true

echo
echo "===== EVENTS (last 30) ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get events --sort-by=.lastTimestamp | tail -n 30 || true
