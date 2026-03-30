#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

FORCE=false
POSITIONAL=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --force) FORCE=true; shift ;;
    *)       POSITIONAL+=("$1"); shift ;;
  esac
done
set -- "${POSITIONAL[@]}"

if [[ $# -lt 1 ]]; then
  echo "Usage: bash infra/scripts/deploy/apply-project.sh <project-dir-name> [kubeconfig-path] [--force]" >&2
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

if [[ "$FORCE" == "true" ]]; then
  NS="$PROJECT_NAME"
  DEPLOYMENTS="$(KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NS" get deploy -o name 2>/dev/null || true)"

  if [[ -z "$DEPLOYMENTS" ]]; then
    echo "==> No deployments found in namespace $NS — skipping rollout restart"
  else
    echo
    echo "==> Force-restarting deployments in $NS"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NS" rollout restart $DEPLOYMENTS
    for dep in $DEPLOYMENTS; do
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NS" rollout status "$dep" --timeout=120s
    done
    echo "==> Force-restart complete"
  fi
fi
