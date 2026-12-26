#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
trap 'rm -rf "$TMP_DIR"' EXIT

PROJECT_COPY="$TMP_DIR/project-dashboard.project.yaml"
cp infra/platform-contract/examples/project-dashboard.project.yaml "$PROJECT_COPY"

python3 control-plane/scripts/add-project-app-ref.py \
  --project-path "$PROJECT_COPY" \
  --app-ref infra/platform-contract/examples/ghost-deployments.app.yaml \
  --write | tee /tmp/paas-control-plane-project-app-ref.json

grep -q '"success": true' /tmp/paas-control-plane-project-app-ref.json
grep -q 'ghost-deployments.app.yaml' "$PROJECT_COPY"
python3 infra/scripts/platform/validate-project-contract.py "$PROJECT_COPY"

PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8789}"
LOG_FILE="/tmp/paas-control-plane-project-app-ref-http.log"

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

cleanup() {
  kill "$PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-project-app-ref-health.json 2>/dev/null; then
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

python3 - "$PORT" <<'PY'
from __future__ import annotations

import json
import sys
import urllib.request

port = sys.argv[1]
payload = {
    "appRef": "infra/platform-contract/examples/ghost-deployments.app.yaml",
    "write": False,
}
data = json.dumps(payload).encode("utf-8")
req = urllib.request.Request(
    f"http://127.0.0.1:{port}/v1/projects/dashboard/apps",
    data=data,
    headers={"content-type": "application/json"},
    method="POST",
)
with urllib.request.urlopen(req, timeout=10) as response:
    result = json.loads(response.read().decode("utf-8"))

if not result.get("success"):
    raise SystemExit(result)
if "ghost-deployments.app.yaml" not in result.get("yaml", ""):
    raise SystemExit(result)

print("OK control-plane project app ref HTTP smoke")
PY

echo "OK control-plane project app ref smoke"
