#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8787}"
LOG_FILE="/tmp/paas-control-plane-http.log"

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

cleanup() {
  kill "$PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-health.json 2>/dev/null; then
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

grep -q '"status": "ok"' /tmp/paas-control-plane-health.json

APP_CONTRACT="$(find infra/platform-contract/examples -maxdepth 1 -type f -name '*.app.yaml' | sort | head -n 1)"
PROJECT_CONTRACT="infra/platform-contract/examples/project-dashboard.project.yaml"

python3 - "$APP_CONTRACT" "$PROJECT_CONTRACT" "$PORT" <<'PY'
from __future__ import annotations

import json
import sys
import urllib.request

app_contract, project_contract, port = sys.argv[1], sys.argv[2], sys.argv[3]

def post(payload: dict) -> dict:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/v1/contracts/validate",
        data=data,
        headers={"content-type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as response:
        return json.loads(response.read().decode("utf-8"))

app = post({"kind": "app", "path": app_contract})
project = post({"kind": "project", "path": project_contract})

if not app.get("valid"):
    raise SystemExit(f"app validation failed: {app}")
if not project.get("valid"):
    raise SystemExit(f"project validation failed: {project}")

print("OK control-plane HTTP contract validation smoke")
PY
