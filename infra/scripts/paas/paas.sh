#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

usage() {
  cat <<'EOF'
usage:
  bash infra/scripts/paas/paas.sh render <app-contract.yaml> [output-dir]
  bash infra/scripts/paas/paas.sh deploy <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh diff   <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh delete <app-contract.yaml> [kubeconfig-path]
EOF
}

need_file() {
  local f="$1"
  [[ -f "$f" ]] || { echo "ERROR: file not found: $f" >&2; exit 1; }
}

need_kubeconfig() {
  local f="$1"
  [[ -f "$f" ]] || { echo "ERROR: kubeconfig not found: $f" >&2; exit 1; }
}

if [[ $# -lt 2 ]]; then
  usage
  exit 1
fi

CMD="$1"
APP_PATH="$2"
APP_ABS="$(python3 - <<PY
from pathlib import Path
print(Path(r'''$APP_PATH''').resolve())
PY
)"

need_file "$APP_ABS"

VALIDATOR="infra/scripts/platform/validate-app-contract.py"
BUNDLER="infra/scripts/platform/render-app-bundle.py"
DEFAULT_KUBECONFIG="$ROOT_DIR/.kube/paas-dev-k3s.yaml"

APP_NAME="$(python3 - <<PY
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print(doc["name"])
PY
)"

OUT_DIR_DEFAULT="$ROOT_DIR/.paas/rendered/$APP_NAME"

case "$CMD" in
  render)
    OUT_DIR="${3:-$OUT_DIR_DEFAULT}"
    mkdir -p "$(dirname "$OUT_DIR")"
    python3 "$VALIDATOR" "$APP_ABS"
    python3 "$BUNDLER" "$APP_ABS" "$OUT_DIR"
    echo
    echo "Bundle rendered in: $OUT_DIR"
    ;;
  deploy)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    need_kubeconfig "$KUBECONFIG_PATH"
    OUT_DIR="$OUT_DIR_DEFAULT"
    mkdir -p "$(dirname "$OUT_DIR")"
    python3 "$VALIDATOR" "$APP_ABS"
    python3 "$BUNDLER" "$APP_ABS" "$OUT_DIR"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl kustomize "$OUT_DIR" >/dev/null
    KUBECONFIG="$KUBECONFIG_PATH" kubectl apply -k "$OUT_DIR"
    ;;
  diff)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    need_kubeconfig "$KUBECONFIG_PATH"
    OUT_DIR="$OUT_DIR_DEFAULT"
    mkdir -p "$(dirname "$OUT_DIR")"
    python3 "$VALIDATOR" "$APP_ABS"
    python3 "$BUNDLER" "$APP_ABS" "$OUT_DIR"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl diff -k "$OUT_DIR" || true
    ;;
  delete)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    need_kubeconfig "$KUBECONFIG_PATH"
    OUT_DIR="$OUT_DIR_DEFAULT"
    mkdir -p "$(dirname "$OUT_DIR")"
    python3 "$VALIDATOR" "$APP_ABS"
    python3 "$BUNDLER" "$APP_ABS" "$OUT_DIR"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl delete -k "$OUT_DIR" || true
    ;;
  *)
    usage
    exit 1
    ;;
esac
