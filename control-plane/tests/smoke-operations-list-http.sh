#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8808}"
LOG_FILE="/tmp/paas-control-plane-operations-list-http.log"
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
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-operations-list-health.json 2>/dev/null; then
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

for name in ["paas-dashboard", "paas-control-plane"]:
    status, payload = request(
        "POST",
        "/v1/operations",
        {
            "type": "platform.restart",
            "target": {"name": name},
            "params": {"dryRun": True},
        },
    )
    if status != 202 or payload.get("status") != "accepted":
        raise SystemExit(f"operation create should be accepted: {status} {payload}")
    if payload.get("execution") != "async":
        raise SystemExit(f"operation should be async: {status} {payload}")

status, listed = request("GET", "/v1/operations?limit=1")
if status != 200:
    raise SystemExit(f"list status failed: {status} {listed}")
if listed.get("count") != 1:
    raise SystemExit(f"limit not respected: {listed}")
if not isinstance(listed.get("operations"), list) or len(listed["operations"]) != 1:
    raise SystemExit(f"invalid operations list: {listed}")

status, accepted = request("GET", "/v1/operations?status=accepted&limit=10")
if status != 200:
    raise SystemExit(f"status filter failed: {status} {accepted}")
if accepted.get("total", 0) < 2:
    raise SystemExit(f"expected at least two accepted operations: {accepted}")
if any(op.get("status") != "accepted" for op in accepted.get("operations", [])):
    raise SystemExit(f"status filter returned wrong status: {accepted}")

status, bad = request("GET", "/v1/operations?limit=bad")
if status != 400:
    raise SystemExit(f"bad limit should fail: {status} {bad}")

print("OK control-plane operations list HTTP smoke")
PYHTTP
