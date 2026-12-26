#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8791}"
LOG_FILE="/tmp/paas-control-plane-project-readonly-http.log"
export PAAS_KUBECONFIG_PATH="$TMP_DIR/missing-kubeconfig.yaml"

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
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-project-readonly-health.json 2>/dev/null; then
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

def get(path: str) -> dict:
    with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=20) as response:
        return json.loads(response.read().decode("utf-8"))

projects = get("/v1/projects")
if not isinstance(projects.get("items"), list):
    raise SystemExit(f"invalid project list payload: {projects}")

info = get(f"/v1/projects/{encoded}")
if info.get("name") != project_name:
    raise SystemExit(f"invalid project info payload: {info}")

for suffix in ["status", "events", "doctor", "diff"]:
    payload = get(f"/v1/projects/{encoded}/{suffix}")
    if payload.get("name") != project_name:
        raise SystemExit(f"invalid project {suffix} payload: {payload}")

print("OK control-plane project readonly HTTP smoke")
PYHTTP
