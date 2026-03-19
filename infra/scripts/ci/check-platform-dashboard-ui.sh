#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:-$HOME/.kube/config}"
NS="platform-dashboard"
LOCAL_PORT="18123"
TARGET_PORT="3000"
LOG_FILE="/tmp/platform-dashboard-portforward.log"

echo "== ensure platform-dashboard service exists =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get svc paas-dashboard >/dev/null

echo
echo "== port-forward platform-dashboard =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" port-forward svc/paas-dashboard "${LOCAL_PORT}:${TARGET_PORT}" >"$LOG_FILE" 2>&1 &
PF_PID=$!
trap 'kill "$PF_PID" >/dev/null 2>&1 || true' EXIT

python3 - <<'PY'
import json
import time
import urllib.request

BASE = "http://127.0.0.1:18123"

def get(path, attempts=20):
    last = None
    for _ in range(attempts):
        try:
            with urllib.request.urlopen(BASE + path, timeout=5) as response:
                body = response.read().decode("utf-8", "replace")
                return response.status, body
        except Exception as exc:
            last = exc
            time.sleep(1)
    raise SystemExit(f"request failed for {path}: {last}")

status, health_body = get("/api/health")
assert status == 200, status
health = json.loads(health_body)
assert health.get("ok") is True, health
assert health.get("mode") == "readonly", health

status, login_body = get("/login")
assert status == 200, status
assert "Sign in" in login_body or "PaaS Dashboard" in login_body, login_body[:200]

status, root_body = get("/")
assert status == 200, status
assert "PaaS Dashboard" in root_body or "Sign in" in root_body, root_body[:200]
assert "read-only mode" in root_body, root_body[:300]
assert "+ Create App" not in root_body, root_body[:300]

print("platform-dashboard UI smoke OK")
print(f"health_ok={health['ok']}")
print(f"health_mode={health.get('mode')}")
print(f"root_contains_dashboard={'PaaS Dashboard' in root_body}")
print(f"root_contains_signin={'Sign in' in root_body}")
PY

echo
echo "== port-forward log =="
sed -n '1,80p' "$LOG_FILE" || true
