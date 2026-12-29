#!/usr/bin/env bash
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"

NAMESPACE="${PAAS_AUTH_NAMESPACE:-platform-shared}"
DEPLOYMENT="${PAAS_AUTH_DEPLOYMENT:-auth}"
MANIFEST="${PAAS_AUTH_MANIFEST:-infra/k3s/projects/platform-shared/auth/deployment.yaml}"
TIMEOUT="${PAAS_AUTH_ROLLOUT_TIMEOUT:-300s}"
DRY_RUN=""

usage() {
  cat <<'EOF'
usage:
  infra/scripts/platform/apply-keycloak-auth.sh [--dry-run-client|--dry-run-server]

description:
  Apply the Keycloak auth deployment manifest and verify rollout.

environment:
  PAAS_AUTH_NAMESPACE        default: platform-shared
  PAAS_AUTH_DEPLOYMENT       default: auth
  PAAS_AUTH_MANIFEST         default: infra/k3s/projects/platform-shared/auth/deployment.yaml
  PAAS_AUTH_ROLLOUT_TIMEOUT  default: 300s
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run-client)
      DRY_RUN="client"
      shift
      ;;
    --dry-run-server)
      DRY_RUN="server"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ ! -f "$MANIFEST" ]]; then
  echo "ERROR: manifest not found: $MANIFEST" >&2
  exit 1
fi

if ! command -v kubectl >/dev/null 2>&1; then
  echo "ERROR: kubectl not found in PATH" >&2
  exit 1
fi

image="$(
  python3 - "$MANIFEST" <<'PY'
from pathlib import Path
import re
import sys

text = Path(sys.argv[1]).read_text()
match = re.search(r"image:\s*(ghcr\.io/lamallamadel/paas-keycloak:[A-Za-z0-9._-]+)", text)
if not match:
    raise SystemExit("ERROR: Keycloak image not found in manifest")
print(match.group(1))
PY
)"

pull_policy="$(
  python3 - "$MANIFEST" <<'PY'
from pathlib import Path
import re
import sys

text = Path(sys.argv[1]).read_text()
match = re.search(r"imagePullPolicy:\s*([A-Za-z]+)", text)
print(match.group(1) if match else "")
PY
)"

if [[ -z "$DRY_RUN" ]]; then
  source infra/scripts/deploy/environment.sh
  require_environment "$KUBECONFIG"
  if [[ "$PAAS_ENV" != dev ]]; then
    echo "ERROR: this manifest holds the dev addresses, use: bash infra/scripts/deploy/apply-project.sh platform-shared" >&2
    exit 1
  fi
fi

echo "Applying Keycloak auth deployment"
echo "namespace:       ${NAMESPACE}"
echo "deployment:      ${DEPLOYMENT}"
echo "manifest:        ${MANIFEST}"
echo "image:           ${image}"
echo "imagePullPolicy: ${pull_policy:-<missing>}"

if [[ "$DRY_RUN" == "client" ]]; then
  kubectl apply --dry-run=client -f "$MANIFEST"
  echo "client dry-run OK"
  exit 0
fi

if [[ "$DRY_RUN" == "server" ]]; then
  kubectl apply --dry-run=server -f "$MANIFEST"
  echo "server dry-run OK"
  exit 0
fi

kubectl apply -f "$MANIFEST"
kubectl -n "$NAMESPACE" rollout status "deployment/${DEPLOYMENT}" --timeout="$TIMEOUT"

echo
echo "Deployment image now:"
kubectl -n "$NAMESPACE" get deployment "$DEPLOYMENT" \
  -o jsonpath='{.spec.template.spec.containers[?(@.name=="keycloak")].image}{"\n"}'

echo
echo "Pods:"
kubectl -n "$NAMESPACE" get pods -l app.kubernetes.io/name="$DEPLOYMENT" -o wide
