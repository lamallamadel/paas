#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${ROOT_DIR}/dist"
STAMP="$(date +%Y%m%d-%H%M%S)"
ZIP_PATH="${OUT_DIR}/paas-${STAMP}.zip"
TMP_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

mkdir -p "${OUT_DIR}"
cd "${ROOT_DIR}"

git archive --format=tar HEAD | tar -xf - -C "${TMP_DIR}"

rm -rf \
  "${TMP_DIR}/.kube" \
  "${TMP_DIR}/.cursor-secrets" \
  "${TMP_DIR}/.paas" \
  "${TMP_DIR}/node_modules" \
  "${TMP_DIR}/dist" \
  "${TMP_DIR}/coverage" \
  "${TMP_DIR}/maquettes" \
  "${TMP_DIR}/paas_dashboard_shell" \
  "${TMP_DIR}/maq_projects" \
  "${TMP_DIR}/dashboard/.next"

find "${TMP_DIR}" \
  \( -name '__pycache__' -o -name '*.pyc' -o -name '*.pyo' -o -name '*.tsbuildinfo' -o -name '.infisical.json' -o -name '.env' -o -name '.env.*' \) \
  -exec rm -rf {} +

(
  cd "${TMP_DIR}"
  zip -qr "${ZIP_PATH}" .
)

echo "ZIP created: ${ZIP_PATH}"
