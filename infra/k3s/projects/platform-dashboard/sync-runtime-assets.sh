#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
TARGET_DIR="$ROOT_DIR/infra/k3s/projects/platform-dashboard/runtime"

rm -rf "$TARGET_DIR"

mkdir -p "$TARGET_DIR/scripts/paas"
mkdir -p "$TARGET_DIR/scripts/platform"
mkdir -p "$TARGET_DIR/scripts/platform/renderers"
mkdir -p "$TARGET_DIR/platform-contract/examples"
mkdir -p "$TARGET_DIR/platform-contract/templates"
mkdir -p "$TARGET_DIR/control-plane/src/paas_control_plane"
mkdir -p "$TARGET_DIR/control-plane/scripts"

cp "$ROOT_DIR/infra/scripts/paas/paas.sh" "$TARGET_DIR/scripts/paas/"
cp "$ROOT_DIR/infra/scripts/paas/build.sh" "$TARGET_DIR/scripts/paas/"
cp "$ROOT_DIR/infra/scripts/paas/update_contract_image.py" "$TARGET_DIR/scripts/paas/"
cp "$ROOT_DIR/infra/scripts/paas/paas_json.py" "$TARGET_DIR/scripts/paas/"
cp "$ROOT_DIR"/infra/scripts/platform/*.py "$TARGET_DIR/scripts/platform/"
cp "$ROOT_DIR"/infra/scripts/platform/renderers/*.py "$TARGET_DIR/scripts/platform/renderers/"
cp "$ROOT_DIR/infra/platform-contract/app-contract.schema.json" "$TARGET_DIR/platform-contract/"
cp "$ROOT_DIR/infra/platform-contract/project-contract.schema.json" "$TARGET_DIR/platform-contract/"
cp "$ROOT_DIR"/infra/platform-contract/templates/*.yaml "$TARGET_DIR/platform-contract/templates/"
cp "$ROOT_DIR"/infra/platform-contract/examples/*.app.yaml "$TARGET_DIR/platform-contract/examples/"
cp "$ROOT_DIR"/infra/platform-contract/examples/*.project.yaml "$TARGET_DIR/platform-contract/examples/"
cp "$ROOT_DIR"/control-plane/src/paas_control_plane/*.py "$TARGET_DIR/control-plane/src/paas_control_plane/"
cp "$ROOT_DIR"/control-plane/scripts/*.py "$TARGET_DIR/control-plane/scripts/"

# Copy the generated marker
cp "$ROOT_DIR/infra/k3s/projects/platform-dashboard/runtime/GENERATED.md" "$TARGET_DIR/GENERATED.md" 2>/dev/null \
  || cat > "$TARGET_DIR/GENERATED.md" <<'MARKER'
# ⚠️ GENERATED — DO NOT EDIT

This directory is a mirror of canonical sources, synced by:
  bash infra/k3s/projects/platform-dashboard/sync-runtime-assets.sh

Edit the originals, then re-run the sync script.
MARKER

echo "runtime assets synced to $TARGET_DIR"
