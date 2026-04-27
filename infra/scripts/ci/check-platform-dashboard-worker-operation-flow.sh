#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:-$HOME/.kube/config}"
NS="${PAAS_DASHBOARD_NAMESPACE:-platform-dashboard}"
DEPLOY="${PAAS_DASHBOARD_DEPLOYMENT:-paas-dashboard}"
WORKER_CONTAINER="${PAAS_DASHBOARD_WORKER_CONTAINER:-paas-control-plane-operations-worker}"
SELECTOR="${PAAS_DASHBOARD_SELECTOR:-app.kubernetes.io/name=paas-dashboard}"

echo "== ensure dashboard deployment exists =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$DEPLOY" >/dev/null

echo
echo "== wait for dashboard rollout =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$DEPLOY" --timeout=180s

echo
echo "== select running dashboard pod =="
pod="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -l "$SELECTOR" \
    -o jsonpath='{range .items[?(@.status.phase=="Running")]}{.metadata.name}{"\n"}{end}' \
    | head -n 1
)"

if [[ -z "$pod" ]]; then
  echo "ERROR: no running dashboard pod found for selector $SELECTOR" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -l "$SELECTOR" -o wide >&2 || true
  exit 1
fi

echo "pod=$pod"

echo
echo "== verify worker container is ready =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pod "$pod" \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" ready="}{.ready}{" restarts="}{.restartCount}{" waiting="}{.state.waiting.reason}{" terminated="}{.state.terminated.reason}{"\n"}{end}'

python3 - "$KUBECONFIG_PATH" "$NS" "$pod" "$WORKER_CONTAINER" <<'PY'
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

print("OK worker container ready")
PY

echo
echo "== create async dry-run operation in shared store =="
operation_json="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$pod" -c "$WORKER_CONTAINER" -- \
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
echo "== wait for worker reconciliation =="
final_json=""
for _ in $(seq 1 40); do
  final_json="$(
    kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$pod" -c "$WORKER_CONTAINER" -- \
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

python3 - <<'PY'
import json
from pathlib import Path

payload = json.loads(Path("/tmp/platform-dashboard-worker-final-operation.json").read_text())

if payload.get("status") != "succeeded":
    raise SystemExit(f"operation did not succeed: {payload}")

result = payload.get("result")
if not isinstance(result, dict):
    raise SystemExit(f"missing operation result: {payload}")

if result.get("status") != "ok":
    raise SystemExit(f"invalid operation result status: {payload}")

message = result.get("message", "")
if "dry-run restart for paas-dashboard" not in message:
    raise SystemExit(f"unexpected operation result message: {payload}")

print("OK operation reconciled to succeeded")
PY

echo
echo "== worker logs tail =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" logs "$pod" -c "$WORKER_CONTAINER" --tail=120 | tee /tmp/platform-dashboard-worker-operation-flow.log

if grep -Ei 'Traceback|CrashLoopBackOff|ModuleNotFoundError|ImportError|Permission denied' /tmp/platform-dashboard-worker-operation-flow.log >/dev/null; then
  echo "ERROR: suspicious worker log detected" >&2
  exit 1
fi

echo
echo "OK platform-dashboard operations worker operation flow smoke"
