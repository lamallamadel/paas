#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8809}"
LOG_FILE="/tmp/paas-control-plane-operations-async-worker.log"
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
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-operations-async-health.json 2>/dev/null; then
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
import os
import subprocess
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

status, created = request(
    "POST",
    "/v1/operations",
    {
        "type": "platform.restart",
        "target": {"name": "paas-dashboard"},
        "params": {"dryRun": True},
        "execution": "async",
    },
)

if status != 202:
    raise SystemExit(f"invalid create status: {status} {created}")
if created.get("status") != "accepted":
    raise SystemExit(f"async operation should be accepted before worker: {created}")
if created.get("execution") != "async":
    raise SystemExit(f"operation execution should be async: {created}")

operation_id = created.get("operationId")
if not isinstance(operation_id, str):
    raise SystemExit(f"invalid operation id: {created}")

status, before = request("GET", f"/v1/operations/{operation_id}")
if status != 200 or before.get("status") != "accepted":
    raise SystemExit(f"operation not persisted as accepted: {status} {before}")

subprocess.run(
    ["python3", "control-plane/scripts/operations-worker.py", "--once", "--limit", "5"],
    check=True,
    env=os.environ.copy(),
)

status, after = request("GET", f"/v1/operations/{operation_id}")
if status != 200:
    raise SystemExit(f"operation get after worker failed: {status} {after}")
if after.get("status") != "succeeded":
    raise SystemExit(f"worker did not succeed operation: {after}")
if not isinstance(after.get("result"), dict) or after["result"].get("status") != "ok":
    raise SystemExit(f"worker result invalid: {after}")

status, listed = request("GET", "/v1/operations?status=succeeded&limit=10")
if status != 200 or listed.get("total", 0) < 1:
    raise SystemExit(f"succeeded list did not include worker result: {status} {listed}")

status, second = request(
    "POST",
    "/v1/operations",
    {
        "type": "platform.restart",
        "target": {"name": "paas-control-plane"},
        "params": {"dryRun": True},
        "async": True,
    },
)
if status != 202 or second.get("status") != "accepted":
    raise SystemExit(f"second async create failed: {status} {second}")

status, reconciled = request("POST", "/v1/operations/reconcile", {"limit": 5})
if status != 200 or reconciled.get("reconciled", 0) < 1:
    raise SystemExit(f"HTTP reconcile failed: {status} {reconciled}")

status, direct = request(
    "POST",
    "/v1/platform/actions/restart?mode=operation",
    {"name": "paas-dashboard", "dryRun": True, "execution": "async"},
)
if status != 202:
    raise SystemExit(f"direct operation endpoint should accept async: {status} {direct}")
if direct.get("status") != "accepted" or direct.get("execution") != "async":
    raise SystemExit(f"direct operation endpoint did not propagate async execution: {direct}")

direct_id = direct.get("operationId")
if not isinstance(direct_id, str):
    raise SystemExit(f"invalid direct operation id: {direct}")

status, direct_after = request("POST", f"/v1/operations/{direct_id}/run", {})
if status != 200 or direct_after.get("status") != "succeeded":
    raise SystemExit(f"direct operation run failed: {status} {direct_after}")

print("OK control-plane operations async worker smoke")
PYHTTP
