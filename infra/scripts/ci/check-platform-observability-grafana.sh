#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
NS="platform-observability"
GRAFANA_ADMIN_USER="${GRAFANA_ADMIN_USER:-}"
GRAFANA_ADMIN_PASSWORD="${GRAFANA_ADMIN_PASSWORD:-}"

if [[ -z "$GRAFANA_ADMIN_USER" || -z "$GRAFANA_ADMIN_PASSWORD" ]]; then
  echo "ERROR: GRAFANA_ADMIN_USER and GRAFANA_ADMIN_PASSWORD must be set for Grafana smoke auth" >&2
  exit 1
fi

echo "== ensure grafana service exists =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get svc grafana >/dev/null

echo
echo "== port-forward grafana =="
pkill -f "kubectl --kubeconfig .* port-forward svc/grafana 13000:3000" 2>/dev/null || true
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" port-forward svc/grafana 13000:3000 >/tmp/platform-observability-grafana-portforward.log 2>&1 &
PF_PID=$!
trap 'kill $PF_PID >/dev/null 2>&1 || true' EXIT

export GRAFANA_ADMIN_USER
export GRAFANA_ADMIN_PASSWORD

python3 - <<'PY'
import base64
import json
import os
import time
import urllib.request

user = os.environ["GRAFANA_ADMIN_USER"]
password = os.environ["GRAFANA_ADMIN_PASSWORD"]
AUTH = base64.b64encode(f"{user}:{password}".encode()).decode()

def get_json(path, attempts=20, auth=False):
    last = None
    for _ in range(attempts):
        try:
            req = urllib.request.Request("http://127.0.0.1:13000" + path)
            if auth:
                req.add_header("Authorization", f"Basic {AUTH}")
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, json.loads(r.read().decode("utf-8", "replace"))
        except Exception as e:
            last = e
            time.sleep(1)
    raise SystemExit(f"request failed for {path}: {last}")

status, health = get_json("/api/health")
assert status == 200, status
assert health.get("database") == "ok", health

status, datasources = get_json("/api/datasources", auth=True)
assert status == 200, status
assert isinstance(datasources, list), datasources

types = {ds.get("type") for ds in datasources}
assert "prometheus" in types, datasources
assert "loki" in types, datasources

print("platform-observability grafana smoke OK")
print(f"datasources={len(datasources)}")
print(f"types={','.join(sorted(types))}")
PY

echo
echo "== port-forward log =="
sed -n '1,80p' /tmp/platform-observability-grafana-portforward.log || true
