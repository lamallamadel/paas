#!/usr/bin/env bash
set -euo pipefail

PAAS_REPO_ROOT="${PAAS_REPO_ROOT:-/platform}"
PAAS_SCRIPT_PATH="${PAAS_SCRIPT_PATH:-$PAAS_REPO_ROOT/infra/scripts/paas/paas.sh}"
PAAS_CONTRACTS_DIR="${PAAS_CONTRACTS_DIR:-$PAAS_REPO_ROOT/infra/platform-contract/examples}"
PAAS_AUDIT_DIR="${PAAS_AUDIT_DIR:-$PAAS_REPO_ROOT/.paas/audit}"
PAAS_K8S_AUTH_MODE="${PAAS_K8S_AUTH_MODE:-kubeconfig}"
PAAS_KUBECONFIG_PATH="${PAAS_KUBECONFIG_PATH:-}"
PAAS_NAMESPACE="${PAAS_NAMESPACE:-platform-dashboard}"
K8S_SERVICEACCOUNT_DIR="${K8S_SERVICEACCOUNT_DIR:-/var/run/secrets/kubernetes.io/serviceaccount}"
PAAS_SKIP_EXEC="${PAAS_SKIP_EXEC:-0}"

if [[ ! -d "$PAAS_REPO_ROOT" ]]; then
  echo "ERROR: repo root not found: $PAAS_REPO_ROOT" >&2
  exit 1
fi

if [[ ! -f "$PAAS_SCRIPT_PATH" ]]; then
  echo "ERROR: paas script not found: $PAAS_SCRIPT_PATH" >&2
  exit 1
fi

if [[ ! -d "$PAAS_CONTRACTS_DIR" ]]; then
  echo "ERROR: contracts dir not found: $PAAS_CONTRACTS_DIR" >&2
  exit 1
fi

mkdir -p "$PAAS_AUDIT_DIR"

if [[ "$PAAS_K8S_AUTH_MODE" == "incluster" && -n "$PAAS_KUBECONFIG_PATH" ]]; then
  : "${KUBERNETES_SERVICE_HOST:?KUBERNETES_SERVICE_HOST is required for incluster auth}"
  : "${KUBERNETES_SERVICE_PORT_HTTPS:?KUBERNETES_SERVICE_PORT_HTTPS is required for incluster auth}"

  TOKEN_FILE="$K8S_SERVICEACCOUNT_DIR/token"
  CA_FILE="$K8S_SERVICEACCOUNT_DIR/ca.crt"

  if [[ ! -f "$TOKEN_FILE" ]]; then
    echo "ERROR: serviceaccount token not found: $TOKEN_FILE" >&2
    exit 1
  fi

  if [[ ! -f "$CA_FILE" ]]; then
    echo "ERROR: serviceaccount CA not found: $CA_FILE" >&2
    exit 1
  fi

  mkdir -p "$(dirname "$PAAS_KUBECONFIG_PATH")"
  cat > "$PAAS_KUBECONFIG_PATH" <<EOF
apiVersion: v1
kind: Config
clusters:
  - name: in-cluster
    cluster:
      server: https://${KUBERNETES_SERVICE_HOST}:${KUBERNETES_SERVICE_PORT_HTTPS}
      certificate-authority: ${CA_FILE}
users:
  - name: service-account
    user:
      tokenFile: ${TOKEN_FILE}
contexts:
  - name: in-cluster
    context:
      cluster: in-cluster
      user: service-account
      namespace: ${PAAS_NAMESPACE}
current-context: in-cluster
EOF
fi

if [[ "$PAAS_SKIP_EXEC" == "1" ]]; then
  echo "dashboard runtime bootstrap OK"
  exit 0
fi

export HOSTNAME=0.0.0.0
export HOST=0.0.0.0
exec node server.js --hostname 0.0.0.0 --port ""
