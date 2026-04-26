#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

APP_CONTRACT="$(find infra/platform-contract/examples -maxdepth 1 -type f -name '*.app.yaml' | sort | head -n 1)"
PROJECT_CONTRACT="infra/platform-contract/examples/project-dashboard.project.yaml"

if [[ -z "${APP_CONTRACT:-}" || ! -f "$APP_CONTRACT" ]]; then
  echo "ERROR: no app contract example found under infra/platform-contract/examples" >&2
  exit 1
fi

if [[ ! -f "$PROJECT_CONTRACT" ]]; then
  echo "ERROR: missing project contract example: $PROJECT_CONTRACT" >&2
  exit 1
fi

python3 control-plane/scripts/validate-contract.py \
  --kind app \
  "$APP_CONTRACT" | tee /tmp/paas-control-plane-app-validation.json

python3 control-plane/scripts/validate-contract.py \
  --kind project \
  "$PROJECT_CONTRACT" | tee /tmp/paas-control-plane-project-validation.json

grep -q '"valid": true' /tmp/paas-control-plane-app-validation.json
grep -q '"valid": true' /tmp/paas-control-plane-project-validation.json

echo "OK control-plane contract validation smoke"
