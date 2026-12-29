#!/usr/bin/env bash
set -euo pipefail

if [[ "${PAAS_ENV:=dev}" != dev ]]; then
  echo "ERROR: reconcile-dev.sh is for dev only, PAAS_ENV is $PAAS_ENV" >&2
  exit 1
fi
export PAAS_ENV

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

KUBECONFIG_PATH="${1:-${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}}"

if [[ ! -f "$KUBECONFIG_PATH" ]]; then
  echo "ERROR: kubeconfig not found: $KUBECONFIG_PATH" >&2
  exit 1
fi

source infra/scripts/deploy/environment.sh
require_environment "$KUBECONFIG_PATH"

echo "==> APPLY ALL (legacy kustomize projects)"
bash infra/scripts/deploy/apply-all-projects.sh "$KUBECONFIG_PATH"

# Apply project contracts if any exist
CONTRACTS_DIR="infra/platform-contract/examples"
mapfile -t CONTRACTS < <(find "$CONTRACTS_DIR" -maxdepth 1 -name '*.project.yaml' -type f 2>/dev/null | sort)
if [[ ${#CONTRACTS[@]} -gt 0 ]]; then
  echo
  echo "==> APPLY PROJECT CONTRACTS"
  for contract in "${CONTRACTS[@]}"; do
    echo
    echo "##################################################"
    echo "APPLY CONTRACT $(basename "$contract")"
    echo "##################################################"
    bash infra/scripts/deploy/apply-project.sh "$contract" "$KUBECONFIG_PATH" || true
  done
fi

echo
echo "==> VALIDATE ALL"
bash infra/scripts/deploy/validate-all-projects.sh "$KUBECONFIG_PATH"

echo
echo "OK: dev reconcile completed."
