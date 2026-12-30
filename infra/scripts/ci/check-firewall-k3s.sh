#!/usr/bin/env bash
# Installs the firewall of the servers and a real K3s on this machine, then knocks from another network.
# Changes the system: only for a throwaway GitHub runner.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
[[ "${GITHUB_ACTIONS:-}" == true ]] || { echo "ERROR: only for a throwaway GitHub runner" >&2; exit 1; }
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
NODE=198.51.100.10 VISITOR=198.51.100.20 ADMIN=203.0.113.7
VERSION="$(sed -n 's/^K3S_VERSION=//p' infra/scripts/bootstrap/install-k3s.sh)"

echo "==> Firewall, as at the first boot"
python3 - "$WORK/firewall.sh" <<'PY'
import sys
sys.path.insert(0, "infra/scripts/ci")
from test_host_firewall import render
open(sys.argv[1], "w").write(render(True))
PY
sudo sh "$WORK/firewall.sh"
sudo nft delete table inet paas_firewall
sudo systemctl start paas-firewall # as at the next boots
sudo nft list table inet paas_firewall

echo "==> A visitor on another network"
sudo ip netns add visitor
sudo ip link add public0 type veth peer name eth0 netns visitor
sudo ip addr add "$NODE/24" dev public0
sudo ip link set public0 up
sudo ip route add "$ADMIN/32" dev public0
sudo ip -n visitor link set eth0 up
sudo ip -n visitor addr add "$VISITOR/24" dev eth0
sudo ip -n visitor addr add "$ADMIN/32" dev eth0

echo "==> K3s $VERSION"
curl -fsSL -o "$WORK/install.sh" "https://raw.githubusercontent.com/k3s-io/k3s/${VERSION/+/%2B}/install.sh"
sudo INSTALL_K3S_VERSION="$VERSION" INSTALL_K3S_EXEC="server --cluster-init" sh "$WORK/install.sh"
k() { sudo k3s kubectl "$@"; }
for _ in $(seq 60); do k -n kube-system get deployment traefik >/dev/null 2>&1 && break; sleep 3; done
k -n kube-system rollout status deployment/traefik --timeout=120s
k -n kube-system rollout status deployment/coredns --timeout=60s
NODE_PORT="$(k -n kube-system get service traefik -o jsonpath='{.spec.ports[0].nodePort}')"

failed=0
knock() { # expected, source, port
  local got=closed
  sudo ip netns exec visitor python3 -c 'import socket, sys
socket.create_connection((sys.argv[2], int(sys.argv[3])), 3, (sys.argv[1], 0))' "$2" "$NODE" "$3" 2>/dev/null && got=open
  if [[ "$got" == "$1" ]]; then echo "ok: $2 port $3 $got"; else echo "FAIL: $2 port $3 is $got"; failed=1; fi
}

echo "==> Without the firewall, the trial sees the open ports"
sudo systemctl stop paas-firewall
sudo nft delete table inet paas_firewall
for port in 80 443 6443 10250 "$NODE_PORT"; do knock open "$VISITOR" "$port"; done

echo "==> With it"
sudo systemctl start paas-firewall
for port in 80 443; do knock open "$VISITOR" "$port"; done
for port in 22 6443 10250 "$NODE_PORT"; do knock closed "$VISITOR" "$port"; done
knock open "$ADMIN" 6443
for port in 10250 "$NODE_PORT"; do knock closed "$ADMIN" "$port"; done

echo "==> Pods keep DNS, the API and the Internet"
k run trial --image=curlimages/curl:8.17.0 --restart=Never --command -- sh -ec '
  curl -sSk -m 10 -o /dev/null https://kubernetes.default.svc
  curl -sS -m 10 -o /dev/null https://github.com'
k wait pod/trial --for=jsonpath='{.status.phase}'=Succeeded --timeout=90s || { k describe pod/trial | tail -15; k logs trial; failed=1; }
k logs -n kube-system deployment/traefik --tail=2 >/dev/null || failed=1 # through the kubelet
exit "$failed"
