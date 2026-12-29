#!/usr/bin/env bash
set -euo pipefail

# Build an app image based on the contract's source configuration.
#
# Usage: build.sh <contract.app.yaml> [kubeconfig-path] [repo-root]
#
# For source.type=git:  submits a Kaniko Job to the cluster
# For source.type=local: runs docker build + push locally
# For source.type=image or no source: no-op

APP_PATH="$1"
KUBECONFIG_PATH="${2:-}"
ROOT_DIR="${3:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)}"

TEMPLATE="$ROOT_DIR/infra/platform-contract/templates/kaniko-build-job.yaml"
UPDATE_IMAGE_SCRIPT="$ROOT_DIR/infra/scripts/paas/update_contract_image.py"

# Extract contract fields via Python
eval "$(python3 - <<PY
from pathlib import Path
import yaml, shlex

doc = yaml.safe_load(Path(r'''$APP_PATH''').read_text())
source = doc.get("source") or {}

print(f"APP_NAME={shlex.quote(doc['name'])}")
print(f"APP_NAMESPACE={shlex.quote(doc['namespace'])}")
print(f"SOURCE_TYPE={shlex.quote(source.get('type', 'image'))}")
print(f"SOURCE_REPO={shlex.quote(source.get('repo', ''))}")
print(f"SOURCE_REF={shlex.quote(source.get('ref', 'main'))}")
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

KUBECTL_ARGS=()
[[ -n "$KUBECONFIG_PATH" && -f "$KUBECONFIG_PATH" ]] && KUBECTL_ARGS+=(--kubeconfig "$KUBECONFIG_PATH")

if [[ "$SOURCE_TYPE" == "git" ]]; then
  if [[ ${#KUBECTL_ARGS[@]} -eq 0 && -z "${KUBERNETES_SERVICE_HOST:-}" && "${PAAS_K8S_AUTH_MODE:-}" != "incluster" ]]; then
    : "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
  fi

  echo "== building $APP_NAME from git ($SOURCE_REPO@$SOURCE_REF) =="

  TIMESTAMP="$(date +%s)"
  JOB_NAME="build-${APP_NAME}-${TIMESTAMP}"

  # Only create a missing namespace, as a deployment would: applying one without
  # labels would remove those of the project, including its pod security level.
  if ! kubectl "${KUBECTL_ARGS[@]}" get namespace "$APP_NAMESPACE" >/dev/null 2>&1; then
    python3 "$ROOT_DIR/infra/scripts/platform/render-app-namespace.py" "$APP_PATH" | kubectl "${KUBECTL_ARGS[@]}" apply -f -
  fi

  # Ensure ghcr-push-secret exists in target namespace for Kaniko to push images
  if [[ -n "${GHCR_PUSH_TOKEN:-}" ]]; then
    GHCR_USER="${GHCR_PUSH_USER:-lamallamadel}"
    # Use environment variables to pass secrets to Python to avoid exposure in process arguments
    SECRET_YAML="$(GHCR_USER="$GHCR_USER" GHCR_PUSH_TOKEN="$GHCR_PUSH_TOKEN" APP_NAMESPACE="$APP_NAMESPACE" python3 - <<'PY'
import os, json, base64, yaml

user = os.environ["GHCR_USER"]
token = os.environ["GHCR_PUSH_TOKEN"]
namespace = os.environ["APP_NAMESPACE"]

auth = base64.b64encode(f"{user}:{token}".encode()).decode()
config = {"auths": {"ghcr.io": {"auth": auth}}}

secret = {
    "apiVersion": "v1",
    "kind": "Secret",
    "metadata": {"name": "ghcr-push-secret", "namespace": namespace},
    "type": "kubernetes.io/dockerconfigjson",
    "data": {
        ".dockerconfigjson": base64.b64encode(
            json.dumps(config, separators=(",", ":")).encode()
        ).decode()
    },
}

print(yaml.safe_dump(secret, sort_keys=False))
PY
)"
    echo "$SECRET_YAML" | kubectl "${KUBECTL_ARGS[@]}" apply -f -
  fi

  # Strip protocol from repo URL — Kaniko template prepends git://
  SOURCE_REPO="${SOURCE_REPO#https://}"
  SOURCE_REPO="${SOURCE_REPO#http://}"
  SOURCE_REPO="${SOURCE_REPO#git://}"

  # Render the Kaniko Job manifest
  JOB_MANIFEST="$(sed \
    -e "s|{{NAME}}|$APP_NAME|g" \
    -e "s|{{NAMESPACE}}|$APP_NAMESPACE|g" \
    -e "s|{{TIMESTAMP}}|$TIMESTAMP|g" \
    -e "s|{{REPO}}|$SOURCE_REPO|g" \
    -e "s|{{REF}}|$SOURCE_REF|g" \
    -e "s|{{DOCKERFILE}}|$SOURCE_DOCKERFILE|g" \
    -e "s|{{REGISTRY}}|$SOURCE_REGISTRY|g" \
    -e "s|{{TAG}}|$TAG|g" \
    "$TEMPLATE")"

  echo "$JOB_MANIFEST" | kubectl "${KUBECTL_ARGS[@]}" apply -f -

  echo "waiting for Job $JOB_NAME to complete (timeout 5m)..."
  BUILD_DEADLINE=$((SECONDS + 300))
  while true; do
    JOB_JSON="$(kubectl "${KUBECTL_ARGS[@]}" -n "$APP_NAMESPACE" get "job/$JOB_NAME" -o json)"

    SUCCEEDED="$(python3 - <<'PY_INNER' "$JOB_JSON"
import json, sys
doc = json.loads(sys.argv[1])
print(int((doc.get("status") or {}).get("succeeded") or 0))
PY_INNER
)"
    FAILED="$(python3 - <<'PY_INNER' "$JOB_JSON"
import json, sys
doc = json.loads(sys.argv[1])
print(int((doc.get("status") or {}).get("failed") or 0))
PY_INNER
)"

    if [[ "$SUCCEEDED" -gt 0 ]]; then
      break
    fi

    if [[ "$FAILED" -gt 0 ]]; then
      echo "ERROR: build job failed" >&2
      kubectl "${KUBECTL_ARGS[@]}" -n "$APP_NAMESPACE" logs "job/$JOB_NAME" --tail=120 || true
      exit 1
    fi

    if [[ "$SECONDS" -ge "$BUILD_DEADLINE" ]]; then
      echo "ERROR: build job timed out" >&2
      kubectl "${KUBECTL_ARGS[@]}" -n "$APP_NAMESPACE" logs "job/$JOB_NAME" --tail=120 || true
      exit 1
    fi

    sleep 3
  done

  echo "build succeeded: $FULL_IMAGE"

  # Update contract image field
  python3 "$UPDATE_IMAGE_SCRIPT" "$APP_PATH" "$FULL_IMAGE"
  echo "updated contract image → $FULL_IMAGE"

  # Cleanup job
  kubectl "${KUBECTL_ARGS[@]}" -n "$APP_NAMESPACE" delete "job/$JOB_NAME" --ignore-not-found || true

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
