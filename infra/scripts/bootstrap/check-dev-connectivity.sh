#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

source infra/scripts/bootstrap/load-dev-inventory.sh "${1:-infra/bootstrap/dev-inventory.env}"

targets=("$CONTROL_PLANE_IP" "$WORKER_1_IP" "$WORKER_2_IP")

echo "Checking SSH connectivity..."
for ip in "${targets[@]}"; do
  echo " - ${SSH_USER}@${ip}:${SSH_PORT}"
  ssh -p "$SSH_PORT" $SSH_OPTS "${SSH_USER}@${ip}" 'echo OK: $(hostname) $(whoami)'
done

echo "OK: SSH connectivity validated."
