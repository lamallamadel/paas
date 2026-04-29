#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8796}"
LOG_FILE="/tmp/paas-control-plane-project-services-http.log"
export PAAS_KUBECONFIG_PATH="$TMP_DIR/missing-kubeconfig.yaml"

PROJECT_CONTRACT="infra/platform-contract/examples/project-dashboard.project.yaml"
APP_CONTRACT="infra/platform-contract/examples/ghost-deployments.app.yaml"
PROJECT_BACKUP="$TMP_DIR/project-dashboard.project.yaml.backup"
APP_BACKUP="$TMP_DIR/ghost-deployments.app.yaml.backup"
cp "$PROJECT_CONTRACT" "$PROJECT_BACKUP"
cp "$APP_CONTRACT" "$APP_BACKUP"

cleanup() {
  kill "${PID:-}" >/dev/null 2>&1 || true
  if [[ -f "$PROJECT_BACKUP" ]]; then
    cp "$PROJECT_BACKUP" "$PROJECT_CONTRACT"
  fi
  if [[ -f "$APP_BACKUP" ]]; then
    cp "$APP_BACKUP" "$APP_CONTRACT"
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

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

def request(method: str, path: str, payload: dict | None = None) -> dict:
    data = json.dumps(payload or {}).encode("utf-8")
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=data if method != "GET" else None,
        headers={"content-type": "application/json"},
        method=method,
    )
    with urllib.request.urlopen(req, timeout=60) as response:
        return json.loads(response.read().decode("utf-8"))

info = request("GET", f"/v1/projects/{encoded_project}/services/keycloak")
if info.get("name") != "keycloak":
    raise SystemExit(f"invalid service info payload: {info}")
if info.get("projectName") != project:
    raise SystemExit(f"invalid service project payload: {info}")

added = request("POST", f"/v1/projects/{encoded_project}/services", {
    "serviceType": "redis",
    "mode": "shared",
    "options": [],
})
if not isinstance(added.get("success"), bool):
    raise SystemExit(f"invalid add payload: {added}")

attached = request("POST", f"/v1/projects/{encoded_project}/services/keycloak/attach", {
    "appName": "ghost-deployments",
    "alias": "auth",
    "theme": {"login": "platform-default"},
})
if not isinstance(attached.get("success"), bool):
    raise SystemExit(f"invalid attach payload: {attached}")

detached = request("POST", f"/v1/projects/{encoded_project}/services/keycloak/detach", {
    "appName": "ghost-deployments",
})
if not isinstance(detached.get("success"), bool):
    raise SystemExit(f"invalid detach payload: {detached}")

removed = request("POST", f"/v1/projects/{encoded_project}/services/redis", {})
if not isinstance(removed.get("success"), bool):
    raise SystemExit(f"invalid remove payload: {removed}")

print("OK control-plane project services HTTP smoke")
PYHTTP
