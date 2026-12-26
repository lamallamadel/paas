#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8799}"
LOG_FILE="/tmp/paas-control-plane-platform-actions-http.log"
export PAAS_KUBECONFIG_PATH="$TMP_DIR/missing-kubeconfig.yaml"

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
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-platform-actions-health.json 2>/dev/null; then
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

def post(payload: dict) -> tuple[int, dict]:
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/v1/platform/actions/restart",
        data=json.dumps(payload).encode("utf-8"),
        headers={"content-type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode("utf-8"))

status, payload = post({"name": "paas-dashboard", "dryRun": True})
if status != 200:
    raise SystemExit(f"invalid dry-run HTTP status: {status} {payload}")
if payload.get("status") != "ok":
    raise SystemExit(f"invalid dry-run payload: {payload}")
if not payload.get("message", "").startswith("dry-run restart for paas-dashboard"):
    raise SystemExit(f"invalid dry-run message: {payload}")

status, payload = post({"dryRun": True})
if status != 400:
    raise SystemExit(f"invalid missing-name HTTP status: {status} {payload}")
if payload.get("error") != "missing name":
    raise SystemExit(f"invalid missing-name payload: {payload}")

print("OK control-plane platform actions HTTP smoke")
PYHTTP
