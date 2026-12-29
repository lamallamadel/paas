#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
DASHBOARD_NS="${PAAS_DASHBOARD_NAMESPACE:-platform-dashboard}"
SHARED_NS="${PAAS_SHARED_NAMESPACE:-platform-shared}"
WORKER_SELECTOR="${PAAS_OPERATIONS_WORKER_SELECTOR:-app.kubernetes.io/name=paas-control-plane-operations-worker}"
WORKER_CONTAINER="${PAAS_DASHBOARD_WORKER_CONTAINER:-paas-control-plane-operations-worker}"
POSTGRES_HOST="${PAAS_OPERATIONS_POSTGRES_HOST:-postgres.platform-shared.svc.cluster.local}"
POSTGRES_PORT="${PAAS_OPERATIONS_POSTGRES_PORT:-5432}"

echo "== ensure postgres and worker exist =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$SHARED_NS" get svc postgres >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$SHARED_NS" get deploy postgres >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" get deploy paas-control-plane-operations-worker >/dev/null

echo
echo "== wait for postgres and worker rollouts =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$SHARED_NS" rollout status deploy/postgres --timeout=180s
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" rollout status deploy/paas-control-plane-operations-worker --timeout=180s

echo
echo "== postgres secret keys =="
secret_json="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$SHARED_NS" get secret postgres-secret -o json
)"
POSTGRES_SECRET_JSON="$secret_json" python3 - <<'PY_SECRET_KEYS'
import json
import os

payload = json.loads(os.environ["POSTGRES_SECRET_JSON"])
for key in sorted((payload.get("data") or {}).keys()):
    print(key)
PY_SECRET_KEYS

echo
echo "== select worker pod =="
worker_pod="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" get pods -l "$WORKER_SELECTOR" \
    -o jsonpath='{range .items[?(@.status.phase=="Running")]}{.metadata.name}{"\n"}{end}' \
    | head -n 1
)"
if [[ -z "$worker_pod" ]]; then
  echo "ERROR: no running worker pod found" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" get pods -l "$WORKER_SELECTOR" -o wide >&2 || true
  exit 1
fi
echo "worker_pod=$worker_pod"

echo
echo "== test postgres DNS and TCP from worker pod =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" exec -i "$worker_pod" -c "$WORKER_CONTAINER" -- \
  python3 - "$POSTGRES_HOST" "$POSTGRES_PORT" <<'PY_TCP'
import socket
import sys

host = sys.argv[1]
port = int(sys.argv[2])

print("resolving", host)
print(socket.gethostbyname(host))

import pg8000  # noqa: F401
print("PG_DRIVER_OK pg8000")

sock = socket.socket()
sock.settimeout(8)
try:
    sock.connect((host, port))
    print("TCP_OK", host, port)
finally:
    sock.close()
PY_TCP

echo
echo "OK platform-dashboard postgres connectivity"
