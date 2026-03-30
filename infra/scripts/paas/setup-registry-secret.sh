#!/usr/bin/env bash
set -euo pipefail

# Creates a docker-registry secret for GHCR (or other OCI registry) in a given namespace.
# Used by paas.sh for apps with source.type=git or source.type=local that push/pull images.
#
# Usage:
#   bash setup-registry-secret.sh <namespace> <secret-name> --server <registry> --user <user> --token <token> [kubeconfig]
#
# Example:
#   bash setup-registry-secret.sh project-myapp ghcr-push-secret --server ghcr.io --user myuser --token ghp_xxx

usage() {
  cat <<'EOF'
usage: setup-registry-secret.sh <namespace> <secret-name> --server <registry> --user <user> --token <token> [kubeconfig]
EOF
}

if [[ $# -lt 2 ]]; then
  usage
  exit 1
fi

NAMESPACE="$1"
SECRET_NAME="$2"
shift 2

SERVER=""
USER=""
TOKEN=""
KUBECONFIG_PATH="${KUBECONFIG:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --server)
      SERVER="${2:-}"
      [[ -n "$SERVER" ]] || { echo "ERROR: missing value for --server" >&2; exit 1; }
      shift 2
      ;;
    --user)
      USER="${2:-}"
      [[ -n "$USER" ]] || { echo "ERROR: missing value for --user" >&2; exit 1; }
      shift 2
      ;;
    --token)
      TOKEN="${2:-}"
      [[ -n "$TOKEN" ]] || { echo "ERROR: missing value for --token" >&2; exit 1; }
      shift 2
      ;;
    --*)
      echo "ERROR: unsupported option: $1" >&2
      usage
      exit 1
      ;;
    *)
      KUBECONFIG_PATH="$1"
      shift
      ;;
  esac
done

if [[ -z "$SERVER" || -z "$USER" || -z "$TOKEN" ]]; then
  echo "ERROR: --server, --user, and --token are all required" >&2
  usage
  exit 1
fi

KUBECTL_ARGS=()
[[ -n "$KUBECONFIG_PATH" ]] && KUBECTL_ARGS+=(--kubeconfig "$KUBECONFIG_PATH")

# Delete existing secret if present, then recreate
kubectl "${KUBECTL_ARGS[@]}" -n "$NAMESPACE" delete secret "$SECRET_NAME" --ignore-not-found

kubectl "${KUBECTL_ARGS[@]}" -n "$NAMESPACE" create secret docker-registry "$SECRET_NAME" \
  --docker-server="$SERVER" \
  --docker-username="$USER" \
  --docker-password="$TOKEN"

echo "created secret $SECRET_NAME in namespace $NAMESPACE for $SERVER"
