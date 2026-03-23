#!/usr/bin/env bash
set -euo pipefail

echo "Checking forbidden tracked files..."

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "ERROR: this check must run inside a git work tree" >&2
  exit 1
fi

mapfile -t hits < <(
  git ls-files | grep -E '(^\.kube/|(^|/)\.terraform/|\.tfstate$|\.tfstate\.backup$|(^|/)kubeconfig([^/]*$)|(^|/).*\.kubeconfig$)' || true
)

if ((${#hits[@]} > 0)); then
  echo "Forbidden tracked files detected:"
  printf ' - %s\n' "${hits[@]}"
  exit 1
fi

echo "OK: no forbidden tracked files found."
