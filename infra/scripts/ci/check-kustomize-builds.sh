#!/usr/bin/env bash
set -euo pipefail

ROOT="infra/k3s/projects"

if [[ ! -d "$ROOT" ]]; then
  echo "ERROR: $ROOT not found" >&2
  exit 1
fi

if ! command -v kubectl >/dev/null 2>&1; then
  echo "ERROR: kubectl is required for kustomize build validation" >&2
  exit 1
fi

echo "Checking kustomize builds under $ROOT ..."

found=0

while IFS= read -r -d '' kfile; do
  dir="$(dirname "$kfile")"
  found=1
  echo " - building $dir"
  kubectl kustomize "$dir" >/dev/null
done < <(find "$ROOT" -mindepth 2 -maxdepth 2 -type f -name 'kustomization.yaml' -print0 | sort -z)

if [[ "$found" -eq 0 ]]; then
  echo "ERROR: no kustomization.yaml files found under $ROOT" >&2
  exit 1
fi

echo "OK: all kustomize builds succeeded."
