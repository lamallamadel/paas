#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
NS="platform-observability"

echo "== ensure prometheus service exists =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get svc prometheus >/dev/null

echo
echo "== port-forward prometheus =="
pkill -f "kubectl --kubeconfig .* port-forward svc/prometheus 19090:9090" 2>/dev/null || true
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" port-forward svc/prometheus 19090:9090 >/tmp/platform-observability-prometheus-portforward.log 2>&1 &
PF_PID=$!
trap 'kill $PF_PID >/dev/null 2>&1 || true' EXIT

python3 - <<'PY'
import json
import time
import urllib.request

def get_status(path, attempts=20):
    last = None
    for _ in range(attempts):
        try:
            with urllib.request.urlopen("http://127.0.0.1:19090" + path, timeout=5) as r:
                body = r.read().decode("utf-8", "replace")
                return r.status, body
        except Exception as e:
            last = e
            time.sleep(1)
    raise SystemExit(f"request failed for {path}: {last}")

status, healthy = get_status("/-/healthy")
assert status == 200, status

status, ready = get_status("/-/ready")
assert status == 200, status

status, raw_targets = get_status("/api/v1/targets")
assert status == 200, status
targets = json.loads(raw_targets)
assert targets.get("status") == "success", targets

print("platform-observability prometheus smoke OK")
print(f"healthy={healthy.strip()}")
print(f"ready={ready.strip()}")
print(f"active_targets={len(targets.get('data', {}).get('activeTargets', []))}")
PY

echo
echo "== port-forward log =="
sed -n '1,80p' /tmp/platform-observability-prometheus-portforward.log || true
