#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

KUBECONFIG_PATH="${1:-${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}}"

if [[ ! -f "$KUBECONFIG_PATH" ]]; then
  echo "ERROR: kubeconfig not found: $KUBECONFIG_PATH" >&2
  exit 1
fi

source infra/scripts/deploy/environment.sh
require_environment "$KUBECONFIG_PATH"

mapfile -t PROJECTS < <(environment_projects)

if [[ ${#PROJECTS[@]} -eq 0 ]]; then
  echo "ERROR: no projects found" >&2
  exit 1
fi

FAILED=0

for project in "${PROJECTS[@]}"; do
  echo
  echo "##################################################"
  echo "VALIDATE $project"
  echo "##################################################"
  if ! bash infra/scripts/deploy/validate-project.sh "$project" "$KUBECONFIG_PATH"; then
    echo "VALIDATION FAILED: $project" >&2
    FAILED=1
  fi
done

exit "$FAILED"
