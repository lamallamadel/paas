#!/usr/bin/env bash
set -euo pipefail

INVENTORY_FILE="${1:?Give the inventory file, see infra/bootstrap/inventory.env.example}"

if [[ ! -f "$INVENTORY_FILE" ]]; then
  echo "ERROR: inventory file not found: $INVENTORY_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
source "$INVENTORY_FILE"

: "${CONTROL_PLANE_IP:?Missing CONTROL_PLANE_IP in $INVENTORY_FILE}"
: "${WORKER_1_IP:?Missing WORKER_1_IP in $INVENTORY_FILE}"
: "${WORKER_2_IP:?Missing WORKER_2_IP in $INVENTORY_FILE}"

export SSH_USER="${SSH_USER:-root}"
export SSH_PORT="${SSH_PORT:-22}"
export SSH_OPTS="${SSH_OPTS:--o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=$HOME/.ssh/known_hosts}"
export K3S_VERSION="${K3S_VERSION:-}"
export K3S_CHANNEL="${K3S_CHANNEL:-stable}"
export K3S_TOKEN="${K3S_TOKEN:-}"
export KUBECONFIG_LOCAL_PATH="${KUBECONFIG_LOCAL_PATH:?Missing KUBECONFIG_LOCAL_PATH in $INVENTORY_FILE}"

export CONTROL_PLANE_IP WORKER_1_IP WORKER_2_IP
export SSH_USER SSH_PORT SSH_OPTS K3S_VERSION K3S_CHANNEL K3S_TOKEN KUBECONFIG_LOCAL_PATH
