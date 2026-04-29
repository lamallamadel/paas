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
