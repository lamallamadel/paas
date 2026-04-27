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
cp "$ROOT_DIR/infra/scripts/paas/paas_json.py" "$TARGET_DIR/scripts/paas/"
cp "$ROOT_DIR"/infra/scripts/platform/*.py "$TARGET_DIR/scripts/platform/"
cp "$ROOT_DIR"/infra/scripts/platform/renderers/*.py "$TARGET_DIR/scripts/platform/renderers/"
cp "$ROOT_DIR/infra/platform-contract/app-contract.schema.json" "$TARGET_DIR/platform-contract/"
cp "$ROOT_DIR/infra/platform-contract/project-contract.schema.json" "$TARGET_DIR/platform-contract/"
cp "$ROOT_DIR"/infra/platform-contract/templates/*.yaml "$TARGET_DIR/platform-contract/templates/"
cp "$ROOT_DIR"/infra/platform-contract/examples/*.app.yaml "$TARGET_DIR/platform-contract/examples/"
cp "$ROOT_DIR"/infra/platform-contract/examples/*.project.yaml "$TARGET_DIR/platform-contract/examples/"
cp "$ROOT_DIR"/control-plane/src/paas_control_plane/*.py "$TARGET_DIR/control-plane/src/paas_control_plane/"
cp "$ROOT_DIR/control-plane/scripts/operations-worker.py" "$TARGET_DIR/control-plane/scripts/"

echo "runtime assets synced to $TARGET_DIR"
