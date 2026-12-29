#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
NS="project-ghost-registry"

echo "== ensure ghost-registry service exists =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get svc ghost-registry >/dev/null

echo
echo "== port-forward ghost-registry =="
pkill -f "kubectl --kubeconfig .* port-forward svc/ghost-registry 18080:3000" 2>/dev/null || true
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" port-forward svc/ghost-registry 18080:3000 >/tmp/ghost-registry-portforward.log 2>&1 &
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
            with urllib.request.urlopen("http://127.0.0.1:18080" + path, timeout=5) as r:
                return r.status, json.loads(r.read().decode("utf-8", "replace"))
        except Exception as e:
            last = e
            time.sleep(1)
    raise SystemExit(f"request failed for {path}: {last}")

status, health = get_json("/health")
assert status == 200, status
assert health.get("status") == "healthy", health

status, categories = get_json("/api/categories")
assert status == 200, status
assert isinstance(categories.get("categories"), list), categories
assert len(categories["categories"]) >= 1, categories

status, extensions = get_json("/api/extensions")
assert status == 200, status
assert isinstance(extensions.get("extensions"), list), extensions

print("ghost-registry API smoke OK")
print(f"extensions={len(extensions['extensions'])}")
print(f"categories={len(categories['categories'])}")
PY

echo
echo "== port-forward log =="
sed -n '1,80p' /tmp/ghost-registry-portforward.log || true
