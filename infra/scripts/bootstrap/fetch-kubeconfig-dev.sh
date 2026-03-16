#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

source infra/scripts/bootstrap/load-dev-inventory.sh "${1:-infra/bootstrap/dev-inventory.env}"

mkdir -p "$(dirname "$KUBECONFIG_LOCAL_PATH")"

echo "Fetching kubeconfig from control plane..."
scp -P "$SSH_PORT" $SSH_OPTS "${SSH_USER}@${CONTROL_PLANE_IP}:/etc/rancher/k3s/k3s.yaml" "$KUBECONFIG_LOCAL_PATH"

python3 - <<PY
from pathlib import Path
p = Path(r"${KUBECONFIG_LOCAL_PATH}")
text = p.read_text()
text = text.replace("https://127.0.0.1:6443", "https://${CONTROL_PLANE_IP}:6443")
p.write_text(text)
print(f"Rewritten server endpoint in {p}")
PY

chmod 600 "$KUBECONFIG_LOCAL_PATH"

echo
echo "Local kubeconfig ready:"
echo "  $KUBECONFIG_LOCAL_PATH"
echo
echo "Example:"
echo "  KUBECONFIG=$KUBECONFIG_LOCAL_PATH kubectl get nodes"
