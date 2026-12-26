#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p "$ROOT_DIR")"
trap 'rm -rf "$TMP_DIR"' EXIT

python3 control-plane/scripts/create-app-contract.py \
  --name cp-smoke-app \
  --namespace project-cp-smoke \
  --image nginx:1.27 \
  --port 8080 \
  --output-path "$TMP_DIR/cp-smoke-app.app.yaml" \
  --write | tee /tmp/paas-control-plane-create-app-contract.json

grep -q '"success": true' /tmp/paas-control-plane-create-app-contract.json
grep -q 'namespace: project-cp-smoke' "$TMP_DIR/cp-smoke-app.app.yaml"
python3 infra/scripts/platform/validate-app-contract.py "$TMP_DIR/cp-smoke-app.app.yaml"

PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8788}"
LOG_FILE="/tmp/paas-control-plane-app-contract-http.log"

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

cleanup() {
  kill "$PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-app-contract-health.json 2>/dev/null; then
    ready=1
    break
  fi
  sleep 0.2
done

if [[ "$ready" != "1" ]]; then
  echo "ERROR: control-plane HTTP server did not become ready" >&2
  cat "$LOG_FILE" >&2 || true
  exit 1
fi

python3 - "$PORT" <<'PY'
from __future__ import annotations

import json
import sys
import urllib.request

port = sys.argv[1]
payload = {
    "name": "cp-http-app",
    "namespace": "project-cp-http",
    "image": "nginx:1.27",
    "port": "8080",
}
data = json.dumps(payload).encode("utf-8")
req = urllib.request.Request(
    f"http://127.0.0.1:{port}/v1/apps/contract",
    data=data,
    headers={"content-type": "application/json"},
    method="POST",
)
with urllib.request.urlopen(req, timeout=10) as response:
    result = json.loads(response.read().decode("utf-8"))

if not result.get("success"):
    raise SystemExit(result)
if "namespace: project-cp-http" not in result.get("yaml", ""):
    raise SystemExit(result)

print("OK control-plane app contract HTTP smoke")
PY

echo "OK control-plane app contract smoke"
