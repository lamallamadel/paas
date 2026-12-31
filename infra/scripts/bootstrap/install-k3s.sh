#!/usr/bin/env bash
# Installs K3s on the servers described by Terraform, or brings them back to this configuration.
# Can be run again, for instance after a server was replaced: its data is on a separate disk.
#
#   terraform -chdir=infra/terraform/environments/staging output -json cluster > infra/bootstrap/staging.json
#   K3S_TOKEN=... PAAS_ENV=staging install-k3s.sh infra/bootstrap/staging.json
#
# K3S_TOKEN is chosen once and kept with the key of the backups: without it, the saved state of
# the cluster cannot be restored.
set -euo pipefail

usage() { echo "usage: install-k3s.sh <cluster.json> [--print-config <node>]" >&2; exit 2; }
cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
# The same version as infra/scripts/dev/k3d.yaml, where the platform is tested.
K3S_VERSION=v1.35.2+k3s1
# The resolver of OVHcloud and a public one. The private network also announces two of its own
# to the servers, which refuse every question: pods would fail to find names at random.
RESOLVERS=$'nameserver 213.186.33.99\nnameserver 1.1.1.1'

CLUSTER="${1:-}"
[[ -f "$CLUSTER" ]] || usage
: "${PAAS_ENV:?No environment selected, set PAAS_ENV}"
: "${K3S_TOKEN:?K3S_TOKEN is required, and must stay the same for the life of the cluster}"
[[ "$K3S_TOKEN" =~ ^[A-Za-z0-9]{32,}$ ]] || { echo "ERROR: K3S_TOKEN must have at least 32 letters or digits" >&2; exit 1; }

value() { python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$CLUSTER" "$1"; }
nodes() {
  python3 -c '
import json, sys
nodes = json.load(open(sys.argv[1]))["nodes"]
for n in sorted(nodes, key=lambda n: n["role"] != "server"):
    print(n["name"], n["role"], n["address"], n["volume"])' "$CLUSTER"
}

ENTRY="$(value entry)" SSH_USER="$(value ssh_user)"
[[ "$(value environment)" == "$PAAS_ENV" ]] || { echo "ERROR: $CLUSTER does not describe $PAAS_ENV" >&2; exit 1; }
SERVER="$(nodes | awk '$2 == "server" { print $3 }')"
API="$(python3 -c 'import sys, yaml; print(yaml.safe_load(open(sys.argv[1]))["kubeApiAddress"])' "infra/environments/$PAAS_ENV.yaml")"
[[ "$SERVER" == "$API" ]] || { echo "ERROR: the network policies expect the API at $API, not $SERVER" >&2; exit 1; }

config() { # name, role, address
  cat <<YAML
node-name: $1
node-ip: $3
token: $K3S_TOKEN
resolv-conf: /etc/rancher/k3s/resolv.conf
YAML
  if [[ "$2" == server ]]; then
    cat <<YAML
advertise-address: $3
tls-san: [$ENTRY]
write-kubeconfig-mode: "0600"
cluster-init: true
secrets-encryption: true
etcd-snapshot-schedule-cron: "0 */6 * * *"
etcd-s3: true
etcd-s3-config-secret: k3s-etcd-snapshot-s3-config
YAML
  else
    echo "server: https://$SERVER:6443"
  fi
}

if [[ "${2:-}" == --print-config ]]; then
  while read -r name role address _; do
    [[ "$name" != "${3:-}" ]] || { config "$name" "$role" "$address"; exit; }
  done < <(nodes)
  usage
fi

# Sent through standard input: the token never appears in a command line.
remote_script() { # name, role, address, volume
  cat <<SH
set -euo pipefail
VOLUME='$4' ROLE='$2' K3S_VERSION='$K3S_VERSION'
ADDRESS='$3'
CONFIG='$(config "$1" "$2" "$3")'
RESOLVERS='$RESOLVERS'
SH
  cat <<'SH'
# K3s must not listen on a server that is open to everyone.
nft list table inet paas_firewall >/dev/null || { echo "ERROR: the firewall of this server is not loaded" >&2; exit 1; }

# Pods of different servers talk through the private network. K3s would take the public one.
interface="$(ip -o -4 addr show | awk -v ip="$ADDRESS" '{ split($4, a, "/"); if (a[1] == ip) print $2 }')"
[[ -n "$interface" ]] || { echo "ERROR: this server does not have the address $ADDRESS" >&2; exit 1; }
CONFIG+=$'\n'"flannel-iface: $interface"

# Virtual disks show the start of the volume identifier as their serial number.
for _ in $(seq 30); do
  link="$(find /dev/disk/by-id -name "*${VOLUME:0:20}*" 2>/dev/null | head -n 1)"
  disk="$(readlink -f "${link:-/missing}" || true)"
  [[ ! -b "$disk" ]] || break
  sleep 2
done
[[ -b "$disk" ]] || { echo "ERROR: the data disk $VOLUME is not attached" >&2; exit 1; }
if ! mountpoint -q /var/lib/rancher; then
  # blkid answers 2 when the disk is empty: any other failure must not lead to formatting it.
  status=0; blkid -p "$disk" >/dev/null || status=$?
  case "$status" in
    0) ;;
    2) mkfs.ext4 -q -L paas-data "$disk" ;;
    *) echo "ERROR: cannot read the data disk" >&2; exit 1 ;;
  esac
  mkdir -p /var/lib/rancher
  grep -q ' /var/lib/rancher ' /etc/fstab \
    || echo "UUID=$(blkid -p -s UUID -o value "$disk") /var/lib/rancher ext4 defaults,nofail 0 2" >> /etc/fstab
  systemctl daemon-reload
  mount /var/lib/rancher
fi
# Without its disk, K3s would start an empty cluster.
mkdir -p "/etc/systemd/system/k3s.service.d" "/etc/systemd/system/k3s-agent.service.d"
printf '[Unit]\nRequiresMountsFor=/var/lib/rancher\nConditionPathIsMountPoint=/var/lib/rancher\n' \
  | tee /etc/systemd/system/k3s.service.d/data.conf > /etc/systemd/system/k3s-agent.service.d/data.conf

# The identity of the node stays with its data, or the cluster refuses the replaced server.
mkdir -p /etc/rancher/k3s /var/lib/rancher/node-identity
[[ -e /etc/rancher/node ]] || ln -s /var/lib/rancher/node-identity /etc/rancher/node
changed=false
printf '%s\n' "$CONFIG" | cmp -s - /etc/rancher/k3s/config.yaml || changed=true
printf '%s\n' "$RESOLVERS" | cmp -s - /etc/rancher/k3s/resolv.conf || changed=true
printf '%s\n' "$RESOLVERS" > /etc/rancher/k3s/resolv.conf
(umask 077; printf '%s\n' "$CONFIG" > /etc/rancher/k3s/config.yaml)

installer="$(mktemp)"
curl -fsSL -o "$installer" "https://raw.githubusercontent.com/k3s-io/k3s/${K3S_VERSION/+/%2B}/install.sh"
INSTALL_K3S_VERSION="$K3S_VERSION" INSTALL_K3S_EXEC="$ROLE" sh "$installer"
rm -f "$installer"
# The installer does not look at the configuration.
service=k3s; [[ "$ROLE" == server ]] || service=k3s-agent
[[ "$changed" == false ]] || systemctl restart "$service"
SH
}

SSH_OPTS=(-o StrictHostKeyChecking=accept-new)
while read -r name role address volume; do
  echo "==> $name ($role)"
  if [[ "$role" == server ]]; then
    target=("$SSH_USER@$ENTRY")
  else
    # The other servers accept nothing from the Internet.
    target=(-J "$SSH_USER@$ENTRY" "$SSH_USER@$address")
  fi
  remote_script "$name" "$role" "$address" "$volume" | ssh "${SSH_OPTS[@]}" "${target[@]}" sudo bash -s
done < <(nodes)

export KUBECONFIG="$PWD/.kube/paas-$PAAS_ENV.yaml"
mkdir -p .kube
(umask 077; ssh "${SSH_OPTS[@]}" "$SSH_USER@$ENTRY" sudo cat /etc/rancher/k3s/k3s.yaml < /dev/null \
  | sed "s#https://127.0.0.1:6443#https://127.0.0.1:16443#" > "$KUBECONFIG")
bash infra/scripts/bootstrap/tunnel.sh "$CLUSTER"
kubectl wait --for=condition=Ready node --all --timeout=180s
kubectl -n kube-system create configmap paas-environment --from-literal=name="$PAAS_ENV" --dry-run=client -o yaml | kubectl apply -f -
echo "Ready: export KUBECONFIG=$KUBECONFIG PAAS_ENV=$PAAS_ENV"
