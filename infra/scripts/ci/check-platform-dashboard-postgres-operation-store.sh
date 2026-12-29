#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
DASHBOARD_NS="${PAAS_DASHBOARD_NAMESPACE:-platform-dashboard}"
SHARED_NS="${PAAS_SHARED_NAMESPACE:-platform-shared}"
WORKER_SELECTOR="${PAAS_OPERATIONS_WORKER_SELECTOR:-app.kubernetes.io/name=paas-control-plane-operations-worker}"
WORKER_CONTAINER="${PAAS_DASHBOARD_WORKER_CONTAINER:-paas-control-plane-operations-worker}"
POSTGRES_HOST="${PAAS_OPERATIONS_POSTGRES_HOST:-postgres.platform-shared.svc.cluster.local}"
POSTGRES_PORT="${PAAS_OPERATIONS_POSTGRES_PORT:-5432}"
TABLE="${PAAS_OPERATION_STORE_TABLE:-paas_operations_smoke}"

echo "== ensure postgres and worker exist =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$SHARED_NS" get svc postgres >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$SHARED_NS" get deploy postgres >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" get deploy paas-control-plane-operations-worker >/dev/null

echo
echo "== wait for postgres and worker rollouts =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$SHARED_NS" rollout status deploy/postgres --timeout=180s
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" rollout status deploy/paas-control-plane-operations-worker --timeout=180s

echo
echo "== load postgres credentials without printing values =="
secret_json="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$SHARED_NS" get secret postgres-secret -o json
)"
read_secret_key() {
  local key="$1"
  POSTGRES_SECRET_JSON="$secret_json" KEY="$key" python3 - <<'PY_SECRET'
import base64
import json
import os

payload = json.loads(os.environ["POSTGRES_SECRET_JSON"])
key = os.environ["KEY"]
raw = (payload.get("data") or {}).get(key)
if not raw:
    raise SystemExit(f"missing secret key: {key}")
print(base64.b64decode(raw).decode())
PY_SECRET
}

POSTGRES_DB_VALUE="$(read_secret_key POSTGRES_DB)"
POSTGRES_USER_VALUE="$(read_secret_key POSTGRES_USER)"
POSTGRES_PASSWORD_VALUE="$(read_secret_key POSTGRES_PASSWORD)"

echo "secret keys loaded: POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD"

echo
echo "== select worker pod =="
worker_pod="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" get pods -l "$WORKER_SELECTOR" \
    -o jsonpath='{range .items[?(@.status.phase=="Running")]}{.metadata.name}{"\n"}{end}' \
    | head -n 1
)"
if [[ -z "$worker_pod" ]]; then
  echo "ERROR: no running worker pod found" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" get pods -l "$WORKER_SELECTOR" -o wide >&2 || true
  exit 1
fi
echo "worker_pod=$worker_pod"

echo
echo "== run postgres operation store smoke inside worker pod =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$DASHBOARD_NS" exec -i "$worker_pod" -c "$WORKER_CONTAINER" -- \
  env \
    PAAS_OPERATION_STORE_BACKEND=postgres \
    PAAS_OPERATION_STORE_TABLE="$TABLE" \
    PAAS_OPERATIONS_POSTGRES_HOST="$POSTGRES_HOST" \
    PAAS_OPERATIONS_POSTGRES_PORT="$POSTGRES_PORT" \
    POSTGRES_DB="$POSTGRES_DB_VALUE" \
    POSTGRES_USER="$POSTGRES_USER_VALUE" \
    POSTGRES_PASSWORD="$POSTGRES_PASSWORD_VALUE" \
    python3 - <<'PY_PG_STORE_SMOKE'
from __future__ import annotations

import concurrent.futures
import os
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, "/platform/control-plane/src")

from paas_control_plane import operation_store  # noqa: E402

root = Path("/platform")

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
        "message": f"postgres store executed once count={current}",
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

operation_id = created.get("operationId")
if not isinstance(operation_id, str) or not operation_id.startswith("op_"):
    raise SystemExit(f"invalid operation id: {created}")

if created.get("status") != "accepted":
    raise SystemExit(f"expected accepted async operation: {created}")

with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    futures = [
        pool.submit(operation_store.run_operation_json, root, operation_id, "pg-worker-a"),
        pool.submit(operation_store.run_operation_json, root, operation_id, "pg-worker-b"),
    ]
    results = [future.result(timeout=20) for future in futures]

final = operation_store.get_operation_json(root, operation_id)

if execution_count != 1:
    raise SystemExit(f"operation executed {execution_count} times, expected exactly 1; results={results}; final={final}")

if final.get("status") != "succeeded":
    raise SystemExit(f"operation did not succeed: {final}")

if final.get("leaseWorkerId") not in {"pg-worker-a", "pg-worker-b"}:
    raise SystemExit(f"missing or invalid lease worker: {final}")

if "leaseAcquiredAt" not in final or "leaseReleasedAt" not in final:
    raise SystemExit(f"missing lease timestamps: {final}")

listed = operation_store.list_operations_json(root, status="succeeded", limit=20)
if listed.get("total", 0) < 1:
    raise SystemExit(f"postgres list did not return succeeded operations: {listed}")

created_for_reconcile = operation_store.create_operation_json(
    root,
    {
        "type": "platform.restart",
        "target": {"name": "paas-dashboard"},
        "params": {"dryRun": True},
        "execution": "async",
    },
)

reconciled = operation_store.reconcile_operations_json(root, limit=10)
if reconciled.get("reconciled", 0) < 1:
    raise SystemExit(f"postgres reconcile did not process accepted operation: {reconciled}")

print("OK postgres operation store smoke")
print(f"table={os.environ.get('PAAS_OPERATION_STORE_TABLE')}")
print(f"operation_id={operation_id}")
print(f"leaseWorkerId={final.get('leaseWorkerId')}")
PY_PG_STORE_SMOKE

echo
echo "OK platform-dashboard postgres operation store smoke"
