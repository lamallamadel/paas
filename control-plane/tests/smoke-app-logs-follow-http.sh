#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8805}"
LOG_FILE="/tmp/paas-control-plane-app-logs-follow-http.log"
export PAAS_KUBECONFIG_PATH="$TMP_DIR/missing-kubeconfig.yaml"

cleanup() {
  kill "${PID:-}" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

APP_CONTRACT="$(find infra/platform-contract/examples -maxdepth 1 -type f -name '*.app.yaml' | sort | head -n 1)"
if [[ -z "${APP_CONTRACT:-}" || ! -f "$APP_CONTRACT" ]]; then
  echo "ERROR: no app contract example found under infra/platform-contract/examples" >&2
  exit 1
fi

APP_NAME="$(python3 - "$APP_CONTRACT" <<'PYAPP'
from pathlib import Path
import sys
import yaml

path = Path(sys.argv[1])
data = yaml.safe_load(path.read_text(encoding="utf-8"))
print(data["name"])
PYAPP
)"

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-app-logs-follow-health.json 2>/dev/null; then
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

python3 - "$PORT" "$APP_NAME" <<'PYHTTP'
from __future__ import annotations

import sys
import time
import urllib.parse
import urllib.request

port, app_name = sys.argv[1], sys.argv[2]
encoded = urllib.parse.quote(app_name, safe="")
url = f"http://127.0.0.1:{port}/v1/apps/{encoded}/logs?follow=true"

req = urllib.request.Request(url, headers={"accept": "text/event-stream"}, method="GET")
with urllib.request.urlopen(req, timeout=10) as response:
    content_type = response.headers.get("content-type", "")
    if "text/event-stream" not in content_type:
        raise SystemExit(f"invalid content type: {content_type}")

    observed = []
    deadline = time.time() + 8
    while time.time() < deadline and len(observed) < 20:
        line = response.readline().decode("utf-8", errors="replace")
        if not line:
            break
        observed.append(line.rstrip("\r\n"))
        if line.startswith("event: open"):
            print("OK control-plane app logs follow HTTP smoke")
            break
    else:
        raise SystemExit(f"missing open event: {observed}")
PYHTTP
