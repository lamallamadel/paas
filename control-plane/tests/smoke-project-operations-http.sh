#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p "$ROOT_DIR")"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8793}"
LOG_FILE="/tmp/paas-control-plane-project-operations-http.log"
export PAAS_KUBECONFIG_PATH="$TMP_DIR/missing-kubeconfig.yaml"
export PAAS_OPERATIONS_DIR="$TMP_DIR/operations"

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

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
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
import urllib.error

port, project_name = sys.argv[1], sys.argv[2]
encoded = urllib.parse.quote(project_name, safe="")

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

def assert_accepted(operation: str, payload: dict | None = None) -> str:
    status, result = request("POST", f"/v1/projects/{encoded}/{operation}", payload or {})
    expected_type = f"project.{operation}"

    if status != 202:
        raise SystemExit(f"invalid project {operation} HTTP status: {status} {result}")
    if result.get("type") != expected_type:
        raise SystemExit(f"invalid project {operation} operation type: {result}")
    if result.get("target", {}).get("name") != project_name:
        raise SystemExit(f"invalid project {operation} target: {result}")
    if result.get("status") != "accepted":
        raise SystemExit(f"project {operation} should be accepted, not executed inline: {result}")
    if result.get("execution") != "async":
        raise SystemExit(f"project {operation} should be async: {result}")

    operation_id = result.get("operationId")
    if not isinstance(operation_id, str) or not operation_id.startswith("op_"):
        raise SystemExit(f"invalid project {operation} operation id: {result}")

    get_status, persisted = request("GET", f"/v1/operations/{operation_id}")
    if get_status != 200:
        raise SystemExit(f"failed to fetch project {operation} operation: {get_status} {persisted}")
    if persisted.get("operationId") != operation_id:
        raise SystemExit(f"persisted project {operation} operation id mismatch: {persisted}")
    if persisted.get("status") != "accepted":
        raise SystemExit(f"persisted project {operation} operation should remain accepted before worker: {persisted}")

    return operation_id

assert_accepted("deploy")
assert_accepted("delete", {"purge": False})

print("OK control-plane project operations HTTP smoke")
PYHTTP
