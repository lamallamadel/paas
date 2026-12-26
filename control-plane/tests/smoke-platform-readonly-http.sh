#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8798}"
LOG_FILE="/tmp/paas-control-plane-platform-readonly-http.log"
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
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-platform-readonly-health.json 2>/dev/null; then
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

expected = {
    "database": "postgres",
    "cache": "redis",
    "storage": "object-storage",
    "auth": "auth",
    "messaging": "event-bus",
    "edge": "edge",
    "observability": "observability",
}

for module, component in expected.items():
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/v1/platform/{module}", timeout=20) as response:
        payload = json.loads(response.read().decode("utf-8"))

    if payload.get("component") != component:
        raise SystemExit(f"invalid component for {module}: {payload}")
    if payload.get("status") != "unknown":  # no cluster in this test
        raise SystemExit(f"invalid status for {module}: {payload}")

print("OK control-plane platform readonly HTTP smoke")
PYHTTP
