#!/usr/bin/env bash
set -euo pipefail

# Verify that the runtime mirror under platform-dashboard/runtime/ is in sync
# with the canonical sources. Fails if runtime is stale.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
SYNC_SCRIPT="$REPO_ROOT/infra/k3s/projects/platform-dashboard/sync-runtime-assets.sh"
RUNTIME_DIR="$REPO_ROOT/infra/k3s/projects/platform-dashboard/runtime"

if [[ ! -f "$SYNC_SCRIPT" ]]; then
  echo "ERROR: sync-runtime-assets.sh not found at $SYNC_SCRIPT" >&2
  exit 1
fi

# The cluster only receives the files that the kustomization lists: a module that
# is imported but not listed stops the control plane when it starts.
python3 - "$REPO_ROOT/infra/k3s/projects/platform-dashboard" <<'PY'
import ast
import re
import sys
from pathlib import Path

project = Path(sys.argv[1])
package = project / "runtime/control-plane/src/paas_control_plane"
listed = set(re.findall(r"=runtime/control-plane/src/paas_control_plane/(\w+)\.py", (project / "kustomization.yaml").read_text()))
missing = set()
for name in listed:
    for node in ast.walk(ast.parse((package / f"{name}.py").read_text())):
        if isinstance(node, ast.ImportFrom) and node.level == 1:
            modules = [node.module] if node.module else [alias.name for alias in node.names]
            missing |= {f"{module} (imported by {name})" for module in modules if module not in listed}
if missing:
    sys.exit("ERROR: modules missing from kustomization.yaml: " + ", ".join(sorted(missing)))
PY

echo "Checking runtime mirror freshness ..."

# Save current state
BACKUP_DIR="$(mktemp -d "$REPO_ROOT/.runtime-check-XXXXXX")"
cp -a "$RUNTIME_DIR" "$BACKUP_DIR/runtime-backup"

# Re-sync
bash "$SYNC_SCRIPT" > /dev/null

# Compare
if ! diff -r --brief "$BACKUP_DIR/runtime-backup" "$RUNTIME_DIR" > /dev/null 2>&1; then
  echo "ERROR: runtime/ is stale — files differ from canonical sources." >&2
  echo "Run:  bash infra/k3s/projects/platform-dashboard/sync-runtime-assets.sh" >&2
  echo "Then commit the result." >&2
  # Restore original to keep working tree clean
  rm -rf "$RUNTIME_DIR"
  mv "$BACKUP_DIR/runtime-backup" "$RUNTIME_DIR"
  rm -rf "$BACKUP_DIR"
  exit 1
fi

# Restore and clean up
rm -rf "$RUNTIME_DIR"
mv "$BACKUP_DIR/runtime-backup" "$RUNTIME_DIR"
rm -rf "$BACKUP_DIR"

echo "OK: runtime mirror is in sync with canonical sources."
