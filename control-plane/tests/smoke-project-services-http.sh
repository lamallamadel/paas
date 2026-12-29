#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p "$ROOT_DIR")"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8796}"
LOG_FILE="/tmp/paas-control-plane-project-services-http.log"
export PAAS_KUBECONFIG_PATH="$TMP_DIR/missing-kubeconfig.yaml"
export PAAS_OPERATIONS_DIR="$TMP_DIR/operations"

PROJECT_CONTRACT="infra/platform-contract/examples/project-dashboard.project.yaml"
APP_CONTRACT="infra/platform-contract/examples/ghost-deployments.app.yaml"
DASHBOARD_APP_CONTRACT="dashboard/app-contract.yaml"
PROJECT_BACKUP="$TMP_DIR/project-dashboard.project.yaml.backup"
APP_BACKUP="$TMP_DIR/ghost-deployments.app.yaml.backup"
DASHBOARD_APP_BACKUP="$TMP_DIR/dashboard-app-contract.yaml.backup"
cp "$PROJECT_CONTRACT" "$PROJECT_BACKUP"
cp "$APP_CONTRACT" "$APP_BACKUP"
cp "$DASHBOARD_APP_CONTRACT" "$DASHBOARD_APP_BACKUP"

cleanup() {
  kill "${PID:-}" >/dev/null 2>&1 || true
  if [[ -f "$PROJECT_BACKUP" ]]; then
    cp "$PROJECT_BACKUP" "$PROJECT_CONTRACT"
  fi
  if [[ -f "$APP_BACKUP" ]]; then
    cp "$APP_BACKUP" "$APP_CONTRACT"
  fi
  if [[ -f "$DASHBOARD_APP_BACKUP" ]]; then
    cp "$DASHBOARD_APP_BACKUP" "$DASHBOARD_APP_CONTRACT"
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-project-services-health.json 2>/dev/null; then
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
import urllib.parse
import urllib.request

port = sys.argv[1]
project = "dashboard"
encoded_project = urllib.parse.quote(project, safe="")


def request(method: str, path: str, payload: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(payload or {}).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=data,
        headers={"content-type": "application/json"} if data is not None else {},
        method=method,
    )
    with urllib.request.urlopen(req, timeout=60) as response:
        raw = response.read().decode("utf-8")
        return response.status, json.loads(raw) if raw else {}


def assert_operation(payload: dict, expected_type: str, target_name: str) -> str:
    if payload.get("type") != expected_type:
        raise SystemExit(f"invalid operation type, expected {expected_type}: {payload}")
    if payload.get("status") != "accepted":
        raise SystemExit(f"mutation should be async accepted: {payload}")
    if payload.get("execution") != "async":
        raise SystemExit(f"mutation should report async execution: {payload}")
    operation_id = payload.get("operationId")
    if not isinstance(operation_id, str) or not operation_id.startswith("op_"):
        raise SystemExit(f"invalid operation id: {payload}")
    if not isinstance(payload.get("target"), dict) or payload["target"].get("name") != target_name:
        raise SystemExit(f"invalid operation target: {payload}")
    return operation_id


def run_operation(operation_id: str) -> dict:
    status, payload = request("POST", f"/v1/operations/{operation_id}/run", {})
    if status != 200:
        raise SystemExit(f"operation run failed HTTP status: {status} {payload}")
    if payload.get("status") != "succeeded":
        raise SystemExit(f"operation did not succeed: {payload}")
    result = payload.get("result")
    if not isinstance(result, dict):
        raise SystemExit(f"operation missing result: {payload}")
    if result.get("success") is not True:
        raise SystemExit(f"operation result did not report success: {payload}")
    return result


status, info = request("GET", f"/v1/projects/{encoded_project}/services/keycloak")
if status != 200:
    raise SystemExit(f"invalid service info status: {status} {info}")
if info.get("name") != "keycloak":
    raise SystemExit(f"invalid service info payload: {info}")
if info.get("projectName") != project:
    raise SystemExit(f"invalid service project payload: {info}")
if info.get("mode") != "shared":
    raise SystemExit(f"invalid service mode: {info}")
if info.get("error") == "--app is required for this command":
    raise SystemExit(f"legacy paas_json bug resurfaced: {info}")

status, added = request("POST", f"/v1/projects/{encoded_project}/services", {
    "serviceType": "redis",
    "mode": "dedicated",
    "options": [],
})
if status != 202:
    raise SystemExit(f"service add should return 202 accepted: {status} {added}")
run_operation(assert_operation(added, "project.service.add", project))

attached_apps = info.get("attachedApps")
if not isinstance(attached_apps, list) or not attached_apps:
    raise SystemExit(f"service info should expose at least one project app for attach/detach smoke: {info}")
app_name = str(attached_apps[0])

status, attached = request("POST", f"/v1/projects/{encoded_project}/services/redis/attach", {
    "appName": app_name,
    "alias": "cache",
})
if status != 202:
    raise SystemExit(f"service attach should return 202 accepted: {status} {attached}")
run_operation(assert_operation(attached, "project.service.attach", project))

status, detached = request("POST", f"/v1/projects/{encoded_project}/services/redis/detach", {
    "appName": app_name,
})
if status != 202:
    raise SystemExit(f"service detach should return 202 accepted: {status} {detached}")
run_operation(assert_operation(detached, "project.service.detach", project))

status, removed = request("POST", f"/v1/projects/{encoded_project}/services/redis", {})
if status != 202:
    raise SystemExit(f"service remove should return 202 accepted after add operation ran: {status} {removed}")
run_operation(assert_operation(removed, "project.service.remove", project))

print("OK control-plane project services HTTP smoke")
PYHTTP
