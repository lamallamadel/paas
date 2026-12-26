#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8801}"
LOG_FILE="/tmp/paas-control-plane-project-theme-preview-http.log"

cleanup() {
  kill "${PID:-}" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

PROJECT_CONTRACT="infra/platform-contract/examples/project-dashboard.project.yaml"
if [[ ! -f "$PROJECT_CONTRACT" ]]; then
  echo "ERROR: missing project contract example: $PROJECT_CONTRACT" >&2
  exit 1
fi

PROJECT_NAME="$(python3 - "$PROJECT_CONTRACT" <<'PYP'
from pathlib import Path
import sys
import yaml

path = Path(sys.argv[1])
data = yaml.safe_load(path.read_text(encoding="utf-8"))
print(data["name"])
PYP
)"

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-project-theme-preview-health.json 2>/dev/null; then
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

python3 - "$PORT" "$PROJECT_NAME" <<'PYHTTP'
from __future__ import annotations

import json
import sys
import urllib.parse
import urllib.request

port, project_name = sys.argv[1], sys.argv[2]
encoded = urllib.parse.quote(project_name, safe="")

req = urllib.request.Request(
    f"http://127.0.0.1:{port}/v1/projects/{encoded}/themes/preview",
    data=json.dumps({"appName": "ghost-deployments"}).encode("utf-8"),
    headers={"content-type": "application/json"},
    method="POST",
)

with urllib.request.urlopen(req, timeout=20) as response:
    payload = json.loads(response.read().decode("utf-8"))

if payload.get("project") != project_name:
    raise SystemExit(f"invalid project theme preview payload: {payload}")
if not isinstance(payload.get("themeName"), str) or not payload["themeName"]:
    raise SystemExit(f"invalid themeName: {payload}")
if not isinstance(payload.get("palette"), dict):
    raise SystemExit(f"invalid palette: {payload}")
if not isinstance(payload.get("assets"), dict):
    raise SystemExit(f"invalid assets: {payload}")
if not isinstance(payload.get("warnings"), list):
    raise SystemExit(f"invalid warnings: {payload}")

print("OK control-plane project theme preview HTTP smoke")
PYHTTP
