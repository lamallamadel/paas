#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

KUBECONFIG_PATH="${1:-$ROOT_DIR/.kube/paas-dev-k3s.yaml}"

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

for project in "${PROJECTS[@]}"; do
  echo
  echo "##################################################"
  echo "APPLY $project"
  echo "##################################################"
  bash infra/scripts/deploy/apply-project.sh "$project" "$KUBECONFIG_PATH"
done

echo
echo "OK: all tracked projects applied."
