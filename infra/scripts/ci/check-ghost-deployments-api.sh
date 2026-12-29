#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
NS="project-ghost-deployments"

echo "== ensure ghost-deployments service exists =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get svc ghost-deployments >/dev/null

echo
echo "== port-forward ghost-deployments =="
pkill -f "kubectl --kubeconfig .* port-forward svc/ghost-deployments 18081:3000" 2>/dev/null || true
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" port-forward svc/ghost-deployments 18081:3000 >/tmp/ghost-deployments-portforward.log 2>&1 &
PF_PID=$!
trap 'kill $PF_PID >/dev/null 2>&1 || true' EXIT

python3 - <<'PY'
import json
import time
import urllib.request

def get_json(path, attempts=20):
    last = None
    for _ in range(attempts):
        try:
            with urllib.request.urlopen("http://127.0.0.1:18081" + path, timeout=5) as r:
                body = r.read().decode("utf-8", "replace")
                try:
                    return r.status, json.loads(body)
                except Exception:
                    return r.status, {"_raw": body}
        except Exception as e:
            last = e
            time.sleep(1)
    raise SystemExit(f"request failed for {path}: {last}")

status, health = get_json("/api/health")
assert status == 200, status

print("ghost-deployments API smoke OK")
print(f"health_keys={sorted(list(health.keys()))}")
PY

echo
echo "== port-forward log =="
sed -n '1,80p' /tmp/ghost-deployments-portforward.log || true
