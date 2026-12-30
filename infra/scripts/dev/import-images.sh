#!/usr/bin/env bash
# Copy local images into a k3d cluster, and check that they arrived.
# k3d reports a success even when the copy failed: the cluster then pulls the images without credentials.
set -euo pipefail

[[ $# -ge 2 ]] || { echo "Usage: $0 <cluster> <image>..." >&2; exit 1; }
cluster="$1"; shift

for attempt in 1 2 3; do
  k3d image import --cluster "$cluster" "$@" || true
  missing=()
  for image in "$@"; do
    docker exec "k3d-${cluster}-server-0" crictl inspecti -q "$image" >/dev/null 2>&1 || missing+=("$image")
  done
  (( ${#missing[@]} == 0 )) && exit 0
  echo "Attempt $attempt: not in the cluster: ${missing[*]}" >&2
  sleep 3
done
echo "ERROR: these images could not be copied into the cluster: ${missing[*]}" >&2
exit 1
