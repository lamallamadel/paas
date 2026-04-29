#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8793}"
LOG_FILE="/tmp/paas-control-plane-project-operations-http.log"
export PAAS_KUBECONFIG_PATH="$TMP_DIR/missing-kubeconfig.yaml"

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

cleanup() {
  kill "${PID:-}" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
  rm -rf ".paas/rendered/project-$PROJECT_NAME"
}
trap cleanup EXIT

python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-project-operations-health.json 2>/dev/null; then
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

def post(path: str, payload: dict | None = None) -> dict:
    data = json.dumps(payload or {}).encode("utf-8")
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=data,
        headers={"content-type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as response:
        return json.loads(response.read().decode("utf-8"))

deployed = post(f"/v1/projects/{encoded}/deploy")
if deployed.get("name") != project_name:
    raise SystemExit(f"invalid project deploy payload: {deployed}")
if not isinstance(deployed.get("success"), bool):
    raise SystemExit(f"missing success boolean for deploy: {deployed}")
if not isinstance(deployed.get("output", ""), str):
    raise SystemExit(f"missing output string for deploy: {deployed}")

deleted = post(f"/v1/projects/{encoded}/delete", {"purge": False})
if deleted.get("name") != project_name:
    raise SystemExit(f"invalid project delete payload: {deleted}")
if not isinstance(deleted.get("success"), bool):
    raise SystemExit(f"missing success boolean for delete: {deleted}")
if "purged" not in deleted:
    raise SystemExit(f"missing purged flag for delete: {deleted}")

print("OK control-plane project operations HTTP smoke")
PYHTTP
