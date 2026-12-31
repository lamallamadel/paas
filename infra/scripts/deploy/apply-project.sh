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
  echo "Usage: bash infra/scripts/deploy/apply-project.sh <project-dir-or-contract> [kubeconfig-path] [--force]" >&2
  echo "  Accepts a kustomize project dir name (infra/k3s/projects/<name>)" >&2
  echo "  or a .project.yaml contract file path." >&2
  echo "  PAAS_ENV must name the environment of the cluster: dev or staging." >&2
  exit 1
fi

PROJECT_INPUT="$1"
KUBECONFIG_PATH="${2:-${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}}"

if [[ ! -f "$KUBECONFIG_PATH" ]]; then
  echo "ERROR: kubeconfig not found: $KUBECONFIG_PATH" >&2
  exit 1
fi

source infra/scripts/deploy/environment.sh
require_environment "$KUBECONFIG_PATH"

# Detect mode: project.yaml contract vs legacy kustomize directory
if [[ "$PROJECT_INPUT" == *.project.yaml ]]; then
  # --- Contract-driven deployment ---
  CONTRACT_PATH="$PROJECT_INPUT"
  if [[ ! -f "$CONTRACT_PATH" ]]; then
    echo "ERROR: project contract not found: $CONTRACT_PATH" >&2
    exit 1
  fi

  PROJECT_NAME="$(python3 -c "import yaml,sys; print(yaml.safe_load(open(sys.argv[1]))['name'])" "$CONTRACT_PATH")"
  echo "==> Validating project contract: $CONTRACT_PATH"
  python3 infra/scripts/platform/validate-project-contract.py "$CONTRACT_PATH"

  OUTPUT_DIR="infra/k3s/projects/.rendered/${PROJECT_NAME}"
  echo
  echo "==> Rendering project bundle to $OUTPUT_DIR"
  python3 infra/scripts/platform/render-project-bundle.py "$CONTRACT_PATH" "$OUTPUT_DIR"

  echo
  echo "==> Preflight render $PROJECT_NAME"
  KUBECONFIG="$KUBECONFIG_PATH" kubectl kustomize "$OUTPUT_DIR" >/dev/null

  echo
  echo "==> Applying $PROJECT_NAME with kubeconfig $KUBECONFIG_PATH"
  KUBECONFIG="$KUBECONFIG_PATH" kubectl apply -k "$OUTPUT_DIR" --server-side --force-conflicts

  echo
  echo "==> Applied $PROJECT_NAME (contract-driven)"

  # Resolve namespace for force-restart
  SCOPE="$(python3 -c "import yaml,sys; d=yaml.safe_load(open(sys.argv[1])); print(d.get('scope','project'))" "$CONTRACT_PATH")"
  NS_OVERRIDE="$(python3 -c "import yaml,sys; d=yaml.safe_load(open(sys.argv[1])); ns=d.get('namespace',{}); print(ns.get('name',''))" "$CONTRACT_PATH")"
  if [[ -n "$NS_OVERRIDE" ]]; then
    NS="$NS_OVERRIDE"
  elif [[ "$SCOPE" == "platform" ]]; then
    NS="platform-${PROJECT_NAME}"
  else
    NS="project-${PROJECT_NAME}"
  fi

else
  # --- Legacy kustomize directory deployment ---
  PROJECT_NAME="$PROJECT_INPUT"
  PROJECT_DIR="$(environment_project_dir "$PROJECT_NAME")"

  if [[ ! -d "$PROJECT_DIR" ]]; then
    echo "ERROR: project directory not found: $PROJECT_DIR" >&2
    exit 1
  fi

  if [[ ! -f "$PROJECT_DIR/kustomization.yaml" ]]; then
    echo "ERROR: missing kustomization.yaml in $PROJECT_DIR" >&2
    exit 1
  fi

  echo "==> Preflight render $PROJECT_NAME"
  KUBECONFIG="$KUBECONFIG_PATH" kubectl kustomize "$PROJECT_DIR" >/dev/null

  if [[ "$PROJECT_NAME" == platform-shared ]]; then
    # A Job cannot be modified, and this one must run again when the realm changes.
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n platform-shared delete job provision-paas-realm --ignore-not-found
  fi

  echo
  echo "==> Applying $PROJECT_NAME with kubeconfig $KUBECONFIG_PATH"
  KUBECONFIG="$KUBECONFIG_PATH" kubectl apply -k "$PROJECT_DIR" --server-side --force-conflicts

  echo
  echo "==> Applied $PROJECT_NAME"

  NS="$PROJECT_NAME"
fi

if [[ "$FORCE" == "true" ]]; then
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
