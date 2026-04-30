#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

echo "=== Control-plane production legacy runtime consumer guard ==="

if grep -RInE 'from \.legacy_runtime|run_paas_json|run_paas_json_required|run_paas_json_raw|from \.script_runtime|run_paas_script|popen_paas_script' \
  control-plane/src/paas_control_plane \
  --exclude-dir=__pycache__ \
  --exclude=legacy_runtime.py \
  --exclude=script_runtime.py
then
  echo "ERROR: production code must not consume legacy_runtime.py or script_runtime.py" >&2
  exit 1
fi

echo "OK no production consumer uses legacy_runtime/script_runtime"
