#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
PORT="${PAAS_CONTROL_PLANE_SMOKE_PORT:-8800}"
LOG_FILE="/tmp/paas-control-plane-app-manifests-http.log"
export PAAS_KUBECONFIG_PATH="$TMP_DIR/missing-kubeconfig.yaml"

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

cleanup() {
  kill "${PID:-}" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
  rm -rf ".paas/rendered/$APP_NAME"
}
trap cleanup EXIT

PAAS_CONTROL_PLANE_AUTH_MODE=disabled \
python3 control-plane/scripts/serve.py --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
PID="$!"

ready=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/tmp/paas-control-plane-app-manifests-health.json 2>/dev/null; then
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

import json
import sys
import urllib.parse
import urllib.request

port, app_name = sys.argv[1], sys.argv[2]
encoded = urllib.parse.quote(app_name, safe="")

with urllib.request.urlopen(f"http://127.0.0.1:{port}/v1/apps/{encoded}/manifests", timeout=30) as response:
    payload = json.loads(response.read().decode("utf-8"))

if not isinstance(payload.get("outputDir"), str) or not payload["outputDir"]:
    raise SystemExit(f"invalid outputDir: {payload}")
if not isinstance(payload.get("manifests"), list) or not payload["manifests"]:
    raise SystemExit(f"missing manifests: {payload}")

for manifest in payload["manifests"]:
    if not isinstance(manifest.get("name"), str) or not manifest["name"]:
        raise SystemExit(f"invalid manifest name: {payload}")
    if not isinstance(manifest.get("content"), str) or not manifest["content"].strip():
        raise SystemExit(f"invalid manifest content: {payload}")

print("OK control-plane app manifests HTTP smoke")
PYHTTP
