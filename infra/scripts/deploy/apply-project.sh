#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

if [[ $# -lt 1 ]]; then
  echo "Usage: bash infra/scripts/deploy/apply-project.sh <project-dir-name> [kubeconfig-path]" >&2
  exit 1
fi

PROJECT_NAME="$1"
KUBECONFIG_PATH="${2:-$ROOT_DIR/.kube/paas-dev-k3s.yaml}"
PROJECT_DIR="infra/k3s/projects/${PROJECT_NAME}"

if [[ ! -d "$PROJECT_DIR" ]]; then
  echo "ERROR: project directory not found: $PROJECT_DIR" >&2
  exit 1
fi

if [[ ! -f "$PROJECT_DIR/kustomization.yaml" ]]; then
  echo "ERROR: missing kustomization.yaml in $PROJECT_DIR" >&2
  exit 1
fi

if [[ ! -f "$KUBECONFIG_PATH" ]]; then
  echo "ERROR: kubeconfig not found: $KUBECONFIG_PATH" >&2
  exit 1
fi

echo "==> Preflight render $PROJECT_NAME"
KUBECONFIG="$KUBECONFIG_PATH" kubectl kustomize "$PROJECT_DIR" >/dev/null

echo
echo "==> Applying $PROJECT_NAME with kubeconfig $KUBECONFIG_PATH"
KUBECONFIG="$KUBECONFIG_PATH" kubectl apply -k "$PROJECT_DIR"

echo
echo "==> Applied $PROJECT_NAME"
