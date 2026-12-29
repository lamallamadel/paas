#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
NS="platform-observability"

echo "== ensure loki service exists =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get svc loki >/dev/null

echo
echo "== port-forward loki =="
pkill -f "kubectl --kubeconfig .* port-forward svc/loki 13100:3100" 2>/dev/null || true
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" port-forward svc/loki 13100:3100 >/tmp/platform-observability-loki-portforward.log 2>&1 &
PF_PID=$!
trap 'kill $PF_PID >/dev/null 2>&1 || true' EXIT

python3 - <<'PY'
import json
import time
import urllib.request

def get(path, attempts=20):
    last = None
    for _ in range(attempts):
        try:
            with urllib.request.urlopen("http://127.0.0.1:13100" + path, timeout=5) as r:
                return r.status, r.read().decode("utf-8", "replace")
        except Exception as e:
            last = e
            time.sleep(1)
    raise SystemExit(f"request failed for {path}: {last}")

status, ready = get("/ready")
assert status == 200, status

status, labels_raw = get("/loki/api/v1/labels")
assert status == 200, status
labels = json.loads(labels_raw)
assert labels.get("status") == "success", labels

print("platform-observability loki smoke OK")
print(f"ready={ready.strip()}")
print(f"labels={len(labels.get('data', []))}")
PY

echo
echo "== port-forward log =="
sed -n '1,80p' /tmp/platform-observability-loki-portforward.log || true
