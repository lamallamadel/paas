#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: python3 is required for JSON contract validation" >&2
  exit 1
fi

if ! command -v kubectl >/dev/null 2>&1; then
  echo "ERROR: kubectl is required for paas JSON validation" >&2
  exit 1
fi

SAMPLE_APP="infra/platform-contract/examples/project-pilot.app.yaml"
MISSING_KUBECONFIG="$ROOT_DIR/.kube/does-not-exist-for-json-check.yaml"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

check_json() {
  local label="$1"
  local expected_exit="$2"
  shift 2

  local output
  local status

  set +e
  output="$("$@" 2>&1)"
  status=$?
  set -e

  if [[ "$status" -ne "$expected_exit" ]]; then
    echo "ERROR: $label exited with $status, expected $expected_exit" >&2
    echo "$output" >&2
    exit 1
  fi

  python3 - "$label" "$output" <<'PY'
import json
import sys

label = sys.argv[1]
payload = json.loads(sys.argv[2])

required = {
    "ps": ["items", "warnings", "source"],
    "info": ["name", "namespace", "status", "warnings", "live"],
    "validate": ["valid", "errors"],
    "render": ["outputDir", "files"],
    "status": ["name", "deployments", "pods", "services", "ingresses", "pvcs", "warnings", "status"],
    "events": ["name", "events", "warnings"],
    "doctor": ["overallStatus", "steps"],
    "diff": ["hasChanges", "diff", "warnings"],
}

missing = [key for key in required[label] if key not in payload]
if missing:
    raise SystemExit(f"{label}: missing keys {missing}")
PY

  echo "OK: $label JSON contract"
}

check_json_flexible() {
  local label="$1"
  shift

  local output
  local status

  set +e
  output="$("$@" 2>&1)"
  status=$?
  set -e

  if [[ "$status" -ne 0 && "$status" -ne 2 ]]; then
    echo "ERROR: $label exited with $status, expected 0 or 2" >&2
    echo "$output" >&2
    exit 1
  fi

  python3 - "$label" "$output" <<'PY'
import json
import sys

label = sys.argv[1]
payload = json.loads(sys.argv[2])
required = {
    "ps_default_auth": ["items", "warnings", "source"],
}
missing = [key for key in required[label] if key not in payload]
if missing:
    raise SystemExit(f"{label}: missing keys {missing}")
PY

  echo "OK: $label JSON contract"
}

check_json ps 2 bash infra/scripts/paas/paas.sh ps "$MISSING_KUBECONFIG" --output json
check_json_flexible ps_default_auth bash infra/scripts/paas/paas.sh ps --output json
check_json info 2 bash infra/scripts/paas/paas.sh info "$SAMPLE_APP" "$MISSING_KUBECONFIG" --output json
check_json validate 0 bash infra/scripts/paas/paas.sh validate "$SAMPLE_APP" --output json
check_json render 0 bash infra/scripts/paas/paas.sh render "$SAMPLE_APP" "$TMP_DIR/rendered" --output json
check_json status 2 bash infra/scripts/paas/paas.sh status "$SAMPLE_APP" "$MISSING_KUBECONFIG" --output json
check_json events 2 bash infra/scripts/paas/paas.sh events "$SAMPLE_APP" "$MISSING_KUBECONFIG" --output json
check_json doctor 2 bash infra/scripts/paas/paas.sh doctor "$SAMPLE_APP" "$MISSING_KUBECONFIG" --output json
check_json diff 2 bash infra/scripts/paas/paas.sh diff "$SAMPLE_APP" "$MISSING_KUBECONFIG" --output json
