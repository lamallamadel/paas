#!/usr/bin/env bash
set -euo pipefail

TAG="${1:-}"
MANIFEST="${2:-infra/k3s/projects/platform-shared/auth/deployment.yaml}"
IMAGE_REPO="${PAAS_KEYCLOAK_IMAGE_REPO:-ghcr.io/lamallamadel/paas-keycloak}"

if [[ -z "$TAG" ]]; then
  echo "usage: $0 <tag> [deployment.yaml]" >&2
  echo "example: $0 sha-abc1234" >&2
  exit 2
fi

case "$TAG" in
  dev|sha-[a-f0-9]*|pr-*)
    ;;
  *)
    echo "ERROR: unsupported tag '$TAG'. Expected dev, sha-<commit>, or pr-<id>." >&2
    exit 1
    ;;
esac

if [[ ! -f "$MANIFEST" ]]; then
  echo "ERROR: deployment manifest not found: $MANIFEST" >&2
  exit 1
fi

python3 - "$MANIFEST" "$IMAGE_REPO" "$TAG" <<'PY'
from pathlib import Path
import re
import sys

manifest = Path(sys.argv[1])
repo = sys.argv[2]
tag = sys.argv[3]

text = manifest.read_text()
pattern = re.compile(rf"image:\s*{re.escape(repo)}:[A-Za-z0-9._-]+")
replacement = f"image: {repo}:{tag}"

new_text, count = pattern.subn(replacement, text)

if count != 1:
    raise SystemExit(f"ERROR: expected exactly one Keycloak image occurrence, found {count}")

manifest.write_text(new_text)
print(f"updated {manifest}: {repo}:{tag}")
PY
