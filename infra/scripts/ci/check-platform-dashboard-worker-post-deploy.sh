#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

echo "== platform-dashboard worker runtime smoke =="
infra/scripts/ci/check-platform-dashboard-worker-runtime.sh

echo
echo "== platform-dashboard worker operation flow smoke =="
infra/scripts/ci/check-platform-dashboard-worker-operation-flow.sh

echo
echo "OK platform-dashboard operations worker post-deploy smoke"
