#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8802}"
LOG_FILE="/tmp/paas-control-plane-project-create-http.log"
PROJECT_NAME="cp-project-create-smoke"
PROJECT_PATH="infra/platform-contract/examples/${PROJECT_NAME}.project.yaml"

cleanup() {
  kill "${PID:-}" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
  rm -f "$PROJECT_PATH"
}
trap cleanup EXIT

rm -f "$PROJECT_PATH"

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-project-create-health.json 2>/dev/null; then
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

python3 - "$PORT" "$PROJECT_NAME" "$PROJECT_PATH" <<'PYHTTP'
from __future__ import annotations

import json
from pathlib import Path
import sys
import urllib.request

port, project_name, project_path = sys.argv[1], sys.argv[2], Path(sys.argv[3])

def post(payload: dict) -> tuple[int, dict]:
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/v1/projects",
        data=json.dumps(payload).encode("utf-8"),
        headers={"content-type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8")
        return exc.code, json.loads(raw) if raw else {}

status, payload = post({"name": project_name})
if status != 200:
    raise SystemExit(f"invalid project create status: {status} {payload}")
if payload.get("success") is not True:
    raise SystemExit(f"invalid project create payload: {payload}")
if payload.get("name") != project_name:
    raise SystemExit(f"invalid created project name: {payload}")
if not project_path.exists():
    raise SystemExit(f"project contract was not created: {project_path}")

content = project_path.read_text(encoding="utf-8")
if f"name: {project_name}" not in content:
    raise SystemExit(f"created contract does not contain project name: {content}")

status, payload = post({"name": "Bad_Name"})
if status != 400:
    raise SystemExit(f"invalid bad-name status: {status} {payload}")

print("OK control-plane project create HTTP smoke")
PYHTTP
