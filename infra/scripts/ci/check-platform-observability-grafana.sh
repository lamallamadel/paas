#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:-$HOME/.kube/config}"
NS="platform-observability"

echo "== ensure grafana service exists =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get svc grafana >/dev/null

echo
echo "== port-forward grafana =="
pkill -f "kubectl --kubeconfig .* port-forward svc/grafana 13000:3000" 2>/dev/null || true
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" port-forward svc/grafana 13000:3000 >/tmp/platform-observability-grafana-portforward.log 2>&1 &
PF_PID=$!
trap 'kill $PF_PID >/dev/null 2>&1 || true' EXIT

python3 - <<'PY'
import base64
import json
import time
import urllib.request

AUTH = base64.b64encode(b"admin:dev-grafana-admin-2026").decode()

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
