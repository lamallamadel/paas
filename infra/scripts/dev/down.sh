#!/usr/bin/env bash
# Delete the local dev cluster with all its data. To only pause it: k3d cluster stop paas-dev
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

if [[ "${1:-}" != "--delete-data" ]]; then
  echo "This deletes the dev cluster, its databases and its files. Confirm with: $0 --delete-data" >&2
  exit 1
fi

k3d cluster delete paas-dev
rm -f "$ROOT_DIR/.kube/paas-dev.yaml"
