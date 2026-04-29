#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TMP_DIR="$(mktemp -d -p $ROOT_DIR)"
export PAAS_OPERATIONS_DIR="$TMP_DIR/operations"
export PAAS_OPERATION_LOCK_TTL_SECONDS=1

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

python3 - <<'PY_STALE_LOCK_SMOKE'
from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT_DIR = Path.cwd()
sys.path.insert(0, str(ROOT_DIR / "control-plane" / "src"))

from paas_control_plane import operation_store  # noqa: E402

root = Path(os.environ["PAAS_OPERATIONS_DIR"]).parent
operations_dir = Path(os.environ["PAAS_OPERATIONS_DIR"])

execution_count = 0


def fake_execute(root: Path, operation_type: str, target: dict, params: dict) -> dict:
    global execution_count
    execution_count += 1
    return {
        "status": "ok",
        "message": f"executed count={execution_count}",
        "operationType": operation_type,
    }


operation_store._execute_operation = fake_execute  # type: ignore[attr-defined]


def create_async_operation() -> dict:
    return operation_store.create_operation_json(
        root,
        {
            "type": "platform.restart",
            "target": {"name": "paas-dashboard"},
            "params": {"dryRun": True},
            "execution": "async",
        },
    )


# Active lock must not be stolen.
active = create_async_operation()
active_id = active["operationId"]
active_lock = operations_dir / f"{active_id}.lock"
active_lock.mkdir()
(active_lock / "owner.json").write_text(
    json.dumps(
        {
            "operationId": active_id,
            "workerId": "active-worker",
            "acquiredAt": datetime.now(timezone.utc).isoformat(),
            "ttlSeconds": 60,
        },
        sort_keys=True,
    )
    + "\n",
    encoding="utf-8",
)

active_result = operation_store.run_operation_json(root, active_id, "contender-worker")
if active_result.get("status") != "accepted":
    raise SystemExit(f"active lock should preserve accepted status: {active_result}")
if execution_count != 0:
    raise SystemExit(f"active lock should not execute operation, count={execution_count}")
if not active_lock.exists():
    raise SystemExit("active lock was unexpectedly removed")

# Stale lock must be reclaimed.
stale = create_async_operation()
stale_id = stale["operationId"]
stale_lock = operations_dir / f"{stale_id}.lock"
stale_lock.mkdir()
(stale_lock / "owner.json").write_text(
    json.dumps(
        {
            "operationId": stale_id,
            "workerId": "dead-worker",
            "acquiredAt": (datetime.now(timezone.utc) - timedelta(seconds=60)).isoformat(),
            "ttlSeconds": 1,
        },
        sort_keys=True,
    )
    + "\n",
    encoding="utf-8",
)

stale_result = operation_store.run_operation_json(root, stale_id, "recovery-worker")
if stale_result.get("status") != "succeeded":
    raise SystemExit(f"stale lock operation did not succeed: {stale_result}")
if stale_result.get("leaseWorkerId") != "recovery-worker":
    raise SystemExit(f"stale lock was not recovered by expected worker: {stale_result}")
if execution_count != 1:
    raise SystemExit(f"stale lock execution count expected 1, got {execution_count}")
if stale_lock.exists():
    raise SystemExit("stale lock was not released")

print("OK operation stale-lock TTL smoke")
PY_STALE_LOCK_SMOKE
