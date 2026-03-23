#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${ROOT_DIR}/dist"
STAMP="$(date +%Y%m%d-%H%M%S)"
ZIP_PATH="${OUT_DIR}/paas-${STAMP}.zip"

mkdir -p "${OUT_DIR}"

cd "${ROOT_DIR}"

zip -r "${ZIP_PATH}" . \
  -x '.git/*' \
  -x '.github/workflows/*cache*' \
  -x 'node_modules/*' \
  -x '.next/*' \
  -x 'dist/*' \
  -x 'coverage/*' \
  -x '.DS_Store' \
  -x '*.log' \
  -x '*.tmp' \
  -x '*.swp' \
  -x '*.pyc' \
  -x '*.pyo' \
  -x '*.tsbuildinfo' \
  -x '__pycache__/*' \
  -x '.kube/*' \
  -x '.cursor-secrets/*' \
  -x '.paas/*' \
  -x '.infisical.json' \
  -x '.env' \
  -x '.env.*' \
  -x 'dashboard/.env' \
  -x 'dashboard/.env.*' \
  -x 'infra/**/.env' \
  -x 'infra/**/.env.*'

echo "ZIP created: ${ZIP_PATH}"
