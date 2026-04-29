#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
export PAAS_OPERATIONS_DIR="$TMP_DIR/operations"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

python3 - <<'PY_LOCK_SMOKE'
from __future__ import annotations

import concurrent.futures
import os
import sys
import threading
import time
from pathlib import Path

ROOT_DIR = Path.cwd()
sys.path.insert(0, str(ROOT_DIR / "control-plane" / "src"))

from paas_control_plane import operation_store  # noqa: E402

root = Path(os.environ["PAAS_OPERATIONS_DIR"]).parent

execution_count = 0
execution_lock = threading.Lock()


def fake_execute(root: Path, operation_type: str, target: dict, params: dict) -> dict:
    global execution_count

    with execution_lock:
        execution_count += 1
        current = execution_count

    time.sleep(0.4)
    return {
        "status": "ok",
        "message": f"executed once count={current}",
        "operationType": operation_type,
    }


operation_store._execute_operation = fake_execute  # type: ignore[attr-defined]

created = operation_store.create_operation_json(
    root,
    {
        "type": "platform.restart",
        "target": {"name": "paas-dashboard"},
        "params": {"dryRun": True},
        "execution": "async",
    },
)

operation_id = created["operationId"]
if created["status"] != "accepted":
    raise SystemExit(f"expected accepted operation: {created}")

with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    futures = [
        pool.submit(operation_store.run_operation_json, root, operation_id, "worker-a"),
        pool.submit(operation_store.run_operation_json, root, operation_id, "worker-b"),
    ]
    results = [future.result(timeout=10) for future in futures]

final = operation_store.get_operation_json(root, operation_id)

if execution_count != 1:
    raise SystemExit(f"operation executed {execution_count} times, expected exactly 1; results={results}; final={final}")

if final.get("status") != "succeeded":
    raise SystemExit(f"operation did not succeed: {final}")

if final.get("leaseWorkerId") not in {"worker-a", "worker-b"}:
    raise SystemExit(f"missing or invalid lease worker: {final}")

if "leaseAcquiredAt" not in final or "leaseReleasedAt" not in final:
    raise SystemExit(f"missing lease timestamps: {final}")

lock_dirs = list(Path(os.environ["PAAS_OPERATIONS_DIR"]).glob("*.lock"))
if lock_dirs:
    raise SystemExit(f"operation locks were not released: {lock_dirs}")

print("OK operation locking smoke")
PY_LOCK_SMOKE
