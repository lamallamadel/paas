#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8807}"
LOG_FILE="/tmp/paas-control-plane-operations-optin-http.log"
export PAAS_KUBECONFIG_PATH="$TMP_DIR/missing-kubeconfig.yaml"
export PAAS_OPERATIONS_DIR="$TMP_DIR/operations"

cleanup() {
  kill "${PID:-}" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-operations-optin-health.json 2>/dev/null; then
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

python3 - "$PORT" <<'PYHTTP'
from __future__ import annotations

import json
import sys
import urllib.request

port = sys.argv[1]

def request(method: str, path: str, payload: dict | None = None) -> tuple[int, dict]:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=data,
        headers={"content-type": "application/json"} if payload is not None else {},
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8")
        return exc.code, json.loads(raw) if raw else {}

status, payload = request(
    "POST",
    "/v1/platform/actions/restart?mode=operation",
    {"name": "paas-dashboard", "dryRun": True},
)
if status != 202:
    raise SystemExit(f"invalid platform restart operation status: {status} {payload}")
if payload.get("type") != "platform.restart":
    raise SystemExit(f"invalid operation type: {payload}")
if payload.get("status") != "accepted":
    raise SystemExit(f"operation should be accepted before worker execution: {payload}")
if payload.get("execution") != "async":
    raise SystemExit(f"operation should be async: {payload}")

op_id = payload.get("operationId")
if not isinstance(op_id, str):
    raise SystemExit(f"invalid operation id: {payload}")

status, fetched = request("GET", f"/v1/operations/{op_id}")
if status != 200 or fetched.get("operationId") != op_id:
    raise SystemExit(f"invalid fetched operation: {status} {fetched}")

status, direct = request(
    "POST",
    "/v1/platform/actions/restart",
    {"name": "paas-dashboard", "dryRun": True},
)
if status != 202:
    raise SystemExit(f"platform restart endpoint should now be async-only: {status} {direct}")
if direct.get("status") != "accepted":
    raise SystemExit(f"platform restart direct endpoint should return accepted operation: {direct}")
if direct.get("execution") != "async":
    raise SystemExit(f"platform restart direct endpoint should return async operation: {direct}")
if not isinstance(direct.get("operationId"), str):
    raise SystemExit(f"platform restart direct endpoint missing operation id: {direct}")

print("OK control-plane operations opt-in HTTP smoke")
PYHTTP
