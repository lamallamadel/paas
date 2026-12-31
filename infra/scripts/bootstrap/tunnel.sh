#!/usr/bin/env bash
# Opens the way to the Kubernetes API of a cluster, which is not public: kubectl goes through SSH.
# Does nothing when it is already open. To close it: pkill -f 127.0.0.1:16443
#
#   tunnel.sh infra/bootstrap/staging.json
set -euo pipefail

CLUSTER="${1:-}"
[[ -f "$CLUSTER" ]] || { echo "usage: tunnel.sh <cluster.json>" >&2; exit 2; }
target="$(python3 -c 'import json, sys; c = json.load(open(sys.argv[1])); print(c["ssh_user"] + "@" + c["entry"])' "$CLUSTER")"

if (: < /dev/tcp/127.0.0.1/16443) 2>/dev/null; then exit 0; fi
ssh -fN -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -L 127.0.0.1:16443:127.0.0.1:6443 "$target" < /dev/null
