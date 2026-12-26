#!/usr/bin/env bash
set -euo pipefail

ROOT="${PAAS_REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
TMP="${PAAS_DASHBOARD_CP_SMOKE_WORKTREE:-/tmp/paas-dashboard-control-plane-smoke-$$}"
pick_port() {
  python3 - <<'PYPORT'
import socket
with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
    s.bind(("127.0.0.1", 0))
    print(s.getsockname()[1])
PYPORT
}

CP_PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-$(pick_port)}"
DASH_PORT="${PAAS_DASHBOARD_SMOKE_PORT:-$(pick_port)}"
CP_PID=""
DASH_PID=""

cleanup() {
  set +e
  [[ -n "$DASH_PID" ]] && kill "$DASH_PID" >/dev/null 2>&1 || true
  [[ -n "$CP_PID" ]] && kill "$CP_PID" >/dev/null 2>&1 || true
  cd "$ROOT" >/dev/null 2>&1 || true
  git worktree remove --force "$TMP" >/dev/null 2>&1 || true
}
trap cleanup EXIT

cd "$ROOT"
git worktree add --detach "$TMP" HEAD >/dev/null
cd "$TMP"

# Shared by both processes: exercises real signed calls, not the disabled mode.
export NEXTAUTH_SECRET="integration-smoke-secret"

echo "=== START CONTROL-PLANE ==="
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$CP_PORT" >/tmp/paas-cp-dashboard-integration.log 2>&1 &
CP_PID="$!"

ready=0
for _ in $(seq 1 50); do
  if curl -fsS "http://127.0.0.1:$CP_PORT/health" >/tmp/paas-cp-dashboard-integration-health.json 2>/dev/null; then
    ready=1
    break
  fi
  sleep 0.2
done

if [[ "$ready" != "1" ]]; then
  echo "ERROR: control-plane not ready" >&2
  cat /tmp/paas-cp-dashboard-integration.log >&2 || true
  exit 1
fi
cat /tmp/paas-cp-dashboard-integration-health.json
echo

echo "=== UNSIGNED CALLS ARE REFUSED ==="
code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$CP_PORT/v1/operations")"
[[ "$code" == "401" ]] || { echo "ERROR: expected 401, got $code" >&2; exit 1; }

echo "=== INSTALL DASHBOARD DEPS IF NEEDED ==="
if [[ ! -d dashboard/node_modules ]]; then
  npm --prefix dashboard ci
fi

echo "=== START DASHBOARD WITH CONTROL_PLANE_URL ==="
AUTH_MODE=disabled \
CONTROL_PLANE_TIMEOUT_MS=30000 \
CONTROL_PLANE_URL="http://127.0.0.1:$CP_PORT" \
npm --prefix dashboard run dev -- --hostname 127.0.0.1 --port "$DASH_PORT" >/tmp/paas-dashboard-cp-integration.log 2>&1 &
DASH_PID="$!"

ready=0
for _ in $(seq 1 80); do
  if curl -fsS "http://127.0.0.1:$DASH_PORT/api/health" >/tmp/paas-dashboard-cp-integration-health.json 2>/dev/null; then
    ready=1
    break
  fi
  sleep 0.5
done

if [[ "$ready" != "1" ]]; then
  echo "ERROR: dashboard not ready" >&2
  tail -120 /tmp/paas-dashboard-cp-integration.log >&2 || true
  exit 1
fi
cat /tmp/paas-dashboard-cp-integration-health.json
echo

echo "=== TEST /api/contracts/validate VIA CONTROL-PLANE ==="
cat >/tmp/paas-dashboard-contract-payload.json <<'JSON'
{
  "name": "cp-dashboard-smoke",
  "profile": "default",
  "sourceType": "image",
  "image": "nginx:1.27",
  "port": 8080,
  "host": "cp-dashboard-smoke.dev.local",
  "replicas": 1
}
JSON

curl -fsS \
  -X POST "http://127.0.0.1:$DASH_PORT/api/contracts/validate" \
  -H 'content-type: application/json' \
  --data-binary @/tmp/paas-dashboard-contract-payload.json \
  | tee /tmp/paas-dashboard-contract-validate.json

grep -q '"validationSource"[[:space:]]*:[[:space:]]*"control-plane-app-contract"' /tmp/paas-dashboard-contract-validate.json
grep -q '"valid"[[:space:]]*:[[:space:]]*true' /tmp/paas-dashboard-contract-validate.json
grep -q 'name: cp-dashboard-smoke' /tmp/paas-dashboard-contract-validate.json

echo
echo "=== TEST /api/apps CREATE CONTRACT VIA CONTROL-PLANE ==="
cat >/tmp/paas-dashboard-create-app-payload.json <<'JSON'
{
  "name": "cp-dashboard-create-smoke",
  "profile": "default",
  "sourceType": "image",
  "image": "nginx:1.27",
  "port": 8080,
  "host": "cp-dashboard-create-smoke.dev.local",
  "replicas": 1,
  "deploy": false
}
JSON

curl -fsS \
  -X POST "http://127.0.0.1:$DASH_PORT/api/apps" \
  -H 'content-type: application/json' \
  --data-binary @/tmp/paas-dashboard-create-app-payload.json \
  | tee /tmp/paas-dashboard-create-app.json

grep -q '"success"[[:space:]]*:[[:space:]]*true' /tmp/paas-dashboard-create-app.json
grep -q '"createSource"[[:space:]]*:[[:space:]]*"control-plane"' /tmp/paas-dashboard-create-app.json
grep -q '"contractPath"' /tmp/paas-dashboard-create-app.json

CONTRACT_PATH="$(python3 - <<'PY'
import json
from pathlib import Path
data = json.loads(Path("/tmp/paas-dashboard-create-app.json").read_text())
print(data["contractPath"])
PY
)"

if [[ ! -f "$CONTRACT_PATH" ]]; then
  echo "ERROR: expected contract file not found: $CONTRACT_PATH" >&2
  exit 1
fi

grep -q 'name: cp-dashboard-create-smoke' "$CONTRACT_PATH"
grep -q 'namespace: project-cp-dashboard-create-smoke' "$CONTRACT_PATH"

echo
echo "OK dashboard/control-plane integration smoke"
