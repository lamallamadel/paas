#!/usr/bin/env bash
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"

NS="${NS:-platform-dashboard}"
PROJECT="e2e-contract-store-$(date +%s)"
CP_PORT="${CP_PORT:-18787}"
PF_LOG="/tmp/paas-contract-store-e2e-portforward.log"

# Short-lived operator token, issued inside the control-plane pod.
control_plane_token() {
  kubectl -n "$NS" exec deploy/paas-control-plane -c paas-control-plane -- \
    python3 /platform/control-plane/scripts/issue-token.py
}

cleanup() {
  set +e
  [ -n "${PF_PID:-}" ] && kill "$PF_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "=== E2E CONTRACT STORE PROJECT ==="
echo "project=${PROJECT}"

kubectl -n "$NS" port-forward svc/paas-control-plane "${CP_PORT}:8787" >"$PF_LOG" 2>&1 &
PF_PID=$!
sleep 3

echo
echo "=== CONTROL PLANE HEALTH ==="
curl -fsS "http://127.0.0.1:${CP_PORT}/health"
echo

echo
echo "=== CREATE PROJECT AS ASYNC OPERATION ==="
cat >/tmp/paas-contract-store-create-project.json <<JSON
{
  "name": "${PROJECT}",
  "profile": "default",
  "asOperation": true,
  "execution": "async"
}
JSON

CREATE_RESPONSE="$(curl -fsS -H "Authorization: Bearer $(control_plane_token)" \
  -X POST "http://127.0.0.1:${CP_PORT}/v1/projects" \
  -H 'content-type: application/json' \
  --data-binary @/tmp/paas-contract-store-create-project.json)"

echo "$CREATE_RESPONSE" | python3 -m json.tool

OP_ID="$(python3 - <<PY
import json
payload=json.loads('''$CREATE_RESPONSE''')
print(payload.get("operationId") or payload.get("operation",{}).get("operationId") or "")
PY
)"

if [ -z "$OP_ID" ]; then
  echo "FAIL no operationId returned"
  exit 1
fi

echo
echo "operationId=${OP_ID}"

echo
echo "=== WAIT OPERATION SUCCEEDED ==="
STATUS=""
for _ in $(seq 1 40); do
  OP_JSON="$(curl -fsS -H "Authorization: Bearer $(control_plane_token)" "http://127.0.0.1:${CP_PORT}/v1/operations/${OP_ID}")"
  STATUS="$(python3 - <<PY
import json
payload=json.loads('''$OP_JSON''')
print(payload.get("status",""))
PY
)"
  echo "status=${STATUS}"
  if [ "$STATUS" = "succeeded" ]; then
    echo "$OP_JSON" | python3 -m json.tool
    break
  fi
  if [ "$STATUS" = "failed" ]; then
    echo "$OP_JSON" | python3 -m json.tool
    echo "FAIL operation failed"
    exit 1
  fi
  sleep 1
done

if [ "$STATUS" != "succeeded" ]; then
  echo "FAIL operation did not succeed in time"
  exit 1
fi

if ! echo "$OP_JSON" | grep -q '"contractRegistered"[[:space:]]*:[[:space:]]*true'; then
  echo "FAIL operation did not register contract in shared store"
  exit 2
fi

echo
echo "=== ASSERT CONTROL PLANE READBACK RESTORES CONTRACT ==="
READBACK="$(curl -sS -H "Authorization: Bearer $(control_plane_token)" -w '\nHTTP_STATUS=%{http_code}\n' "http://127.0.0.1:${CP_PORT}/v1/projects/${PROJECT}")"
echo "$READBACK"

if ! echo "$READBACK" | grep -q 'HTTP_STATUS=200'; then
  echo "FAIL /v1/projects/${PROJECT} did not return 200"
  exit 3
fi

CONTRACT_PATH="/platform/infra/platform-contract/examples/${PROJECT}.project.yaml"

echo
echo "=== ASSERT CONTRACT MATERIALIZED IN CONTROL PLANE POD AFTER READBACK ==="
kubectl -n "$NS" exec deploy/paas-control-plane -- test -f "$CONTRACT_PATH"

echo
echo "=== ASSERT PROJECT LIST CONTAINS PROJECT ==="
LIST_JSON="$(curl -fsS -H "Authorization: Bearer $(control_plane_token)" "http://127.0.0.1:${CP_PORT}/v1/projects")"
echo "$LIST_JSON" | python3 -m json.tool | sed -n '1,220p'

python3 - <<PY
import json, sys
payload=json.loads('''$LIST_JSON''')
items=payload.get("items", [])
project="${PROJECT}"
if not any(item.get("projectName") == project or item.get("name") == project for item in items):
    print(f"FAIL project not found in /v1/projects list: {project}")
    sys.exit(4)
PY

echo
echo "PASS contract store E2E: async create -> registry -> readback -> list"
