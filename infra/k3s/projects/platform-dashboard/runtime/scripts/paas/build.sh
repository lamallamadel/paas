#!/usr/bin/env bash
set -euo pipefail

# Build an app image based on the contract's source configuration.
#
# Usage: build.sh <contract.app.yaml> [kubeconfig-path] [repo-root]
#
# For source.type=git:  runs a Job in the platform-builds namespace (build_git.py)
# For source.type=local: runs docker build + push locally
# For source.type=image or no source: no-op

APP_PATH="$1"
KUBECONFIG_PATH="${2:-}"
ROOT_DIR="${3:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)}"

UPDATE_IMAGE_SCRIPT="$ROOT_DIR/infra/scripts/paas/update_contract_image.py"

# Extract contract fields via Python
eval "$(python3 - <<PY
from pathlib import Path
import yaml, shlex

doc = yaml.safe_load(Path(r'''$APP_PATH''').read_text())
source = doc.get("source") or {}

print(f"APP_NAME={shlex.quote(doc['name'])}")
print(f"SOURCE_TYPE={shlex.quote(source.get('type', 'image'))}")
print(f"SOURCE_DOCKERFILE={shlex.quote(source.get('dockerfile', 'Dockerfile'))}")
print(f"SOURCE_CONTEXT={shlex.quote(source.get('context', '.'))}")
print(f"SOURCE_REGISTRY={shlex.quote(source.get('registry', ''))}")
PY
)"

if [[ "$SOURCE_TYPE" == "image" || -z "$SOURCE_TYPE" ]]; then
  echo "source.type is image (or unset) — nothing to build"
  exit 0
fi

TAG="$(date +%Y%m%d-%H%M%S)"
FULL_IMAGE="$SOURCE_REGISTRY/$APP_NAME:$TAG"

if [[ "$SOURCE_TYPE" == "git" ]]; then
  if [[ -n "$KUBECONFIG_PATH" && -f "$KUBECONFIG_PATH" ]]; then
    export KUBECONFIG="$KUBECONFIG_PATH"
  elif [[ -z "${KUBERNETES_SERVICE_HOST:-}" && "${PAAS_K8S_AUTH_MODE:-}" != "incluster" ]]; then
    : "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
  fi
  python3 "$ROOT_DIR/infra/scripts/paas/build_git.py" "$APP_PATH"

elif [[ "$SOURCE_TYPE" == "local" ]]; then
  echo "== building $APP_NAME locally =="

  if [[ -z "$SOURCE_REGISTRY" ]]; then
    echo "ERROR: source.registry is required for local builds" >&2
    exit 1
  fi

  docker build -t "$FULL_IMAGE" -f "$SOURCE_DOCKERFILE" "${SOURCE_CONTEXT:-.}"
  docker push "$FULL_IMAGE"

  echo "pushed: $FULL_IMAGE"

  python3 "$UPDATE_IMAGE_SCRIPT" "$APP_PATH" "$FULL_IMAGE"
  echo "updated contract image → $FULL_IMAGE"
fi
