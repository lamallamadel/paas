#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

source infra/scripts/bootstrap/load-dev-inventory.sh "${1:-infra/bootstrap/dev-inventory.env}"

if [[ -z "${K3S_TOKEN}" ]]; then
  echo "ERROR: K3S_TOKEN is not set in the inventory."
  echo "Refusing automatic random token generation to avoid breaking an existing cluster bootstrap state."
  echo "Set K3S_TOKEN explicitly in infra/bootstrap/dev-inventory.env."
  exit 1
fi

INSTALL_ENV=()
if [[ -n "${K3S_VERSION}" ]]; then
  INSTALL_ENV+=("INSTALL_K3S_VERSION=${K3S_VERSION}")
else
  INSTALL_ENV+=("INSTALL_K3S_CHANNEL=${K3S_CHANNEL}")
fi

echo "Using control plane: ${CONTROL_PLANE_IP}"
echo "Using workers: ${WORKER_1_IP}, ${WORKER_2_IP}"

echo
echo "==> Installing K3s server on control plane"
ssh -p "$SSH_PORT" $SSH_OPTS "${SSH_USER}@${CONTROL_PLANE_IP}" \
  "curl -sfL https://get.k3s.io | env ${INSTALL_ENV[*]} K3S_TOKEN='${K3S_TOKEN}' sh -s - server --write-kubeconfig-mode 644"

for worker_ip in "$WORKER_1_IP" "$WORKER_2_IP"; do
  echo
  echo "==> Installing K3s agent on worker ${worker_ip}"
  ssh -p "$SSH_PORT" $SSH_OPTS "${SSH_USER}@${worker_ip}" \
    "curl -sfL https://get.k3s.io | env ${INSTALL_ENV[*]} K3S_URL='https://${CONTROL_PLANE_IP}:6443' K3S_TOKEN='${K3S_TOKEN}' sh -s - agent"
done

echo
echo "==> Waiting for node readiness view from control plane"
ssh -p "$SSH_PORT" $SSH_OPTS "${SSH_USER}@${CONTROL_PLANE_IP}" \
  "sudo k3s kubectl get nodes -o wide"

echo
echo "OK: K3s install sequence completed."
echo "Next step: bash infra/scripts/bootstrap/fetch-kubeconfig-dev.sh"
