#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

KUBECONFIG_PATH="${1:-${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}}"

if [[ ! -f "$KUBECONFIG_PATH" ]]; then
  echo "ERROR: kubeconfig not found: $KUBECONFIG_PATH" >&2
  exit 1
fi

mapfile -t PROJECTS < <(find infra/k3s/projects -mindepth 2 -maxdepth 2 -type f -name kustomization.yaml | sort | xargs -r -n1 dirname | xargs -r -n1 basename)

if [[ ${#PROJECTS[@]} -eq 0 ]]; then
  echo "ERROR: no projects found" >&2
  exit 1
fi

echo "Projects to apply:"
printf ' - %s\n' "${PROJECTS[@]}"

FAILED=0

for project in "${PROJECTS[@]}"; do
  echo
  echo "##################################################"
  echo "APPLY $project"
  echo "##################################################"
  if ! bash infra/scripts/deploy/apply-project.sh "$project" "$KUBECONFIG_PATH"; then
    echo "APPLY FAILED: $project" >&2
    FAILED=1
  fi
done

echo
if [[ "$FAILED" -ne 0 ]]; then
  echo "ERROR: one or more project applies failed." >&2
  exit 1
fi

echo "OK: all tracked projects applied."
