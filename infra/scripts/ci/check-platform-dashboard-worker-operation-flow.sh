#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
NS="${PAAS_DASHBOARD_NAMESPACE:-platform-dashboard}"
DASHBOARD_DEPLOY="${PAAS_DASHBOARD_DEPLOYMENT:-paas-dashboard}"
WORKER_DEPLOY="${PAAS_OPERATIONS_WORKER_DEPLOYMENT:-paas-control-plane-operations-worker}"
APP_CONTAINER="${PAAS_DASHBOARD_APP_CONTAINER:-paas-dashboard}"
WORKER_CONTAINER="${PAAS_DASHBOARD_WORKER_CONTAINER:-paas-control-plane-operations-worker}"
DASHBOARD_SELECTOR="${PAAS_DASHBOARD_SELECTOR:-app.kubernetes.io/name=paas-dashboard}"
WORKER_SELECTOR="${PAAS_OPERATIONS_WORKER_SELECTOR:-app.kubernetes.io/name=paas-control-plane-operations-worker}"

echo "== ensure dashboard and worker deployments exist =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$DASHBOARD_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$WORKER_DEPLOY" >/dev/null

echo
echo "== wait for dashboard and worker rollouts =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$DASHBOARD_DEPLOY" --timeout=180s
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$WORKER_DEPLOY" --timeout=180s

select_pod() {
  local selector="$1"
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -l "$selector" \
    -o jsonpath='{range .items[?(@.status.phase=="Running")]}{.metadata.name}{"\n"}{end}' \
    | head -n 1
}

echo
echo "== select running dashboard and worker pods =="
dashboard_pod="$(select_pod "$DASHBOARD_SELECTOR")"
worker_pod="$(select_pod "$WORKER_SELECTOR")"
if [[ -z "$dashboard_pod" || -z "$worker_pod" ]]; then
  echo "ERROR: missing running dashboard or worker pod" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -o wide >&2 || true
  exit 1
fi
echo "dashboard_pod=$dashboard_pod"
echo "worker_pod=$worker_pod"

echo
echo "== verify worker container is ready =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pod "$worker_pod" \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" ready="}{.ready}{" restarts="}{.restartCount}{" waiting="}{.state.waiting.reason}{" terminated="}{.state.terminated.reason}{"\n"}{end}'

python3 - "$KUBECONFIG_PATH" "$NS" "$worker_pod" "$WORKER_CONTAINER" <<'PY'
from __future__ import annotations

import json
import subprocess
import sys

kubeconfig, ns, pod, worker_container = sys.argv[1:]

raw = subprocess.check_output(
    ["kubectl", "--kubeconfig", kubeconfig, "-n", ns, "get", "pod", pod, "-o", "json"],
    text=True,
)
payload = json.loads(raw)
statuses = {
    item.get("name"): item
    for item in payload.get("status", {}).get("containerStatuses", [])
    if isinstance(item, dict)
}

status = statuses.get(worker_container)
if not status:
    raise SystemExit(f"missing worker container status: {worker_container}")

waiting = (status.get("state") or {}).get("waiting") or {}
terminated = (status.get("state") or {}).get("terminated") or {}

if waiting.get("reason") in {"CrashLoopBackOff", "ImagePullBackOff", "ErrImagePull", "CreateContainerConfigError"}:
    raise SystemExit(f"worker unhealthy waiting reason: {waiting}")

if terminated.get("reason") not in {None, "", "Completed"}:
    raise SystemExit(f"worker unhealthy terminated reason: {terminated}")

if not status.get("ready"):
    raise SystemExit(f"worker is not ready: {status}")

print("OK standalone worker container ready")
PY

echo
echo "== create async dry-run operation from dashboard pod =="
operation_json="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$dashboard_pod" -c "$APP_CONTAINER" -- \
    python3 - <<'PY'
import json
import sys
from pathlib import Path

sys.path.insert(0, "/platform/control-plane/src")

from paas_control_plane.operation_store import create_operation_json  # noqa: E402

operation = create_operation_json(
    Path("/platform"),
    {
        "type": "platform.restart",
        "target": {"name": "paas-dashboard"},
        "params": {"dryRun": True},
        "execution": "async",
    },
)

print(json.dumps(operation, sort_keys=True))
PY
)"

printf '%s\n' "$operation_json" | tee /tmp/platform-dashboard-worker-created-operation.json

operation_id="$(
  python3 - <<'PY'
import json
from pathlib import Path

payload = json.loads(Path("/tmp/platform-dashboard-worker-created-operation.json").read_text())
op_id = payload.get("operationId")
if not isinstance(op_id, str) or not op_id.startswith("op_"):
    raise SystemExit(f"invalid operation id: {payload}")
if payload.get("status") != "accepted":
    raise SystemExit(f"expected accepted async operation before worker reconciliation: {payload}")
if payload.get("execution") != "async":
    raise SystemExit(f"expected async execution: {payload}")
print(op_id)
PY
)"

echo "operation_id=$operation_id"

echo
echo "== wait for standalone worker reconciliation =="
final_json=""
for _ in $(seq 1 40); do
  final_json="$(
    kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$dashboard_pod" -c "$APP_CONTAINER" -- \
      python3 - "$operation_id" <<'PY'
import json
import sys
from pathlib import Path

sys.path.insert(0, "/platform/control-plane/src")

from paas_control_plane.operation_store import get_operation_json  # noqa: E402

operation = get_operation_json(Path("/platform"), sys.argv[1])
print(json.dumps(operation, sort_keys=True))
PY
  )"

  status="$(
    OPERATION_JSON="$final_json" python3 - <<'PY'
import json
import os

payload = json.loads(os.environ["OPERATION_JSON"])
print(payload.get("status"))
PY
  )"

  echo "status=$status"

  if [[ "$status" == "succeeded" || "$status" == "failed" ]]; then
    break
  fi

  sleep 2
done

printf '%s\n' "$final_json" | tee /tmp/platform-dashboard-worker-final-operation.json

python3 - "$worker_pod" <<'PY'
import json
import sys
from pathlib import Path

worker_pod = sys.argv[1]
payload = json.loads(Path("/tmp/platform-dashboard-worker-final-operation.json").read_text())

if payload.get("status") != "succeeded":
    raise SystemExit(f"operation did not succeed: {payload}")

lease_worker_id = payload.get("leaseWorkerId")
if lease_worker_id != worker_pod:
    raise SystemExit(f"operation was not leased by standalone worker pod {worker_pod}: {payload}")

result = payload.get("result")
if not isinstance(result, dict):
    raise SystemExit(f"missing operation result: {payload}")

if result.get("status") != "ok":
    raise SystemExit(f"invalid operation result status: {payload}")

message = result.get("message", "")
if "dry-run restart for paas-dashboard" not in message:
    raise SystemExit(f"unexpected operation result message: {payload}")

print("OK operation reconciled to succeeded by standalone worker")
PY

echo
echo "== worker logs tail =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" logs "$worker_pod" -c "$WORKER_CONTAINER" --tail=120 | tee /tmp/platform-dashboard-worker-operation-flow.log

if grep -Ei 'Traceback|CrashLoopBackOff|ModuleNotFoundError|ImportError|Permission denied' /tmp/platform-dashboard-worker-operation-flow.log >/dev/null; then
  echo "ERROR: suspicious worker log detected" >&2
  exit 1
fi

echo
echo "OK platform-dashboard operations worker operation flow smoke"
