#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:-$HOME/.kube/config}"
NS="${PAAS_DASHBOARD_NAMESPACE:-platform-dashboard}"
DASHBOARD_DEPLOY="${PAAS_DASHBOARD_DEPLOYMENT:-paas-dashboard}"
WORKER_DEPLOY="${PAAS_OPERATIONS_WORKER_DEPLOYMENT:-paas-control-plane-operations-worker}"
APP_CONTAINER="${PAAS_DASHBOARD_APP_CONTAINER:-paas-dashboard}"
WORKER_CONTAINER="${PAAS_DASHBOARD_WORKER_CONTAINER:-paas-control-plane-operations-worker}"
DASHBOARD_SELECTOR="${PAAS_DASHBOARD_SELECTOR:-app.kubernetes.io/name=paas-dashboard}"
WORKER_SELECTOR="${PAAS_OPERATIONS_WORKER_SELECTOR:-app.kubernetes.io/name=paas-control-plane-operations-worker}"

echo "== ensure dashboard deployment, worker deployment and operations PVC exist =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$DASHBOARD_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$WORKER_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pvc platform-dashboard-operations >/dev/null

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
pod="$(select_pod "$DASHBOARD_SELECTOR")"
worker_pod="$(select_pod "$WORKER_SELECTOR")"
if [[ -z "$pod" || -z "$worker_pod" ]]; then
  echo "ERROR: missing running dashboard or worker pod" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -o wide >&2 || true
  exit 1
fi
echo "pod=$pod"
echo "worker_pod=$worker_pod"

echo
echo "== verify operations directory mount in worker pod =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec "$worker_pod" -c "$WORKER_CONTAINER" -- \
  sh -lc '
    set -eu
    test -d /operations
    test -w /operations
    grep -F " /operations " /proc/mounts >/dev/null
    echo smoke > /operations/.write-test
    cat /operations/.write-test >/dev/null
    rm -f /operations/.write-test
  '

echo
echo "== create async dry-run operation on PVC-backed store from dashboard pod =="
operation_json="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$pod" -c "$APP_CONTAINER" -- \
    python3 - <<'PY_CREATE_OPERATION'
import json
import sys
from pathlib import Path

sys.path.insert(0, "/platform/control-plane/src")

from paas_control_plane.operation_store import create_operation_json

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
PY_CREATE_OPERATION
)"

printf '%s\n' "$operation_json" | tee /tmp/platform-dashboard-pvc-created-operation.json

operation_id="$(
  python3 - <<'PY_PARSE_ID'
import json
from pathlib import Path

payload = json.loads(Path("/tmp/platform-dashboard-pvc-created-operation.json").read_text())
op_id = payload.get("operationId")
if not isinstance(op_id, str) or not op_id.startswith("op_"):
    raise SystemExit(f"invalid operation id: {payload}")
if payload.get("status") != "accepted":
    raise SystemExit(f"expected accepted async operation before worker reconciliation: {payload}")
print(op_id)
PY_PARSE_ID
)"
echo "operation_id=$operation_id"

echo
echo "== wait for operation to succeed before rollout =="
status=""
current_json=""
for _ in $(seq 1 40); do
  current_json="$(
    kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$pod" -c "$APP_CONTAINER" -- \
      python3 - "$operation_id" <<'PY_GET_OPERATION'
import json
import sys
from pathlib import Path

sys.path.insert(0, "/platform/control-plane/src")

from paas_control_plane.operation_store import get_operation_json

print(json.dumps(get_operation_json(Path("/platform"), sys.argv[1]), sort_keys=True))
PY_GET_OPERATION
  )"
  status="$(OPERATION_JSON="$current_json" python3 - <<'PY_STATUS'
import json
import os
print(json.loads(os.environ["OPERATION_JSON"]).get("status"))
PY_STATUS
)"
  echo "status=$status"
  if [[ "$status" == "succeeded" || "$status" == "failed" ]]; then
    break
  fi
  sleep 2
done

if [[ "$status" != "succeeded" ]]; then
  echo "ERROR: operation did not succeed before rollout" >&2
  printf '%s\n' "$current_json" >&2
  exit 1
fi

echo
echo "== force dashboard rollout to prove PVC persistence =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout restart "deployment/$DASHBOARD_DEPLOY"
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$DASHBOARD_DEPLOY" --timeout=180s
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$WORKER_DEPLOY" --timeout=180s

echo
echo "== select new running dashboard pod =="
new_pod="$(select_pod "$DASHBOARD_SELECTOR")"
if [[ -z "$new_pod" ]]; then
  echo "ERROR: no running dashboard pod found after rollout" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -l "$DASHBOARD_SELECTOR" -o wide >&2 || true
  exit 1
fi
echo "new_pod=$new_pod"

echo
echo "== verify operation persisted after rollout =="
final_json="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$new_pod" -c "$APP_CONTAINER" -- \
    python3 - "$operation_id" <<'PY_GET_PERSISTED'
import json
import sys
from pathlib import Path

sys.path.insert(0, "/platform/control-plane/src")

from paas_control_plane.operation_store import get_operation_json

print(json.dumps(get_operation_json(Path("/platform"), sys.argv[1]), sort_keys=True))
PY_GET_PERSISTED
)"
printf '%s\n' "$final_json" | tee /tmp/platform-dashboard-pvc-final-operation.json

python3 - "$operation_id" <<'PY_VALIDATE_PERSISTED'
import json
import sys
from pathlib import Path

expected_id = sys.argv[1]
payload = json.loads(Path("/tmp/platform-dashboard-pvc-final-operation.json").read_text())

if payload.get("operationId") != expected_id:
    raise SystemExit(f"wrong persisted operation id: {payload}")
if payload.get("status") != "succeeded":
    raise SystemExit(f"persisted operation not succeeded: {payload}")
result = payload.get("result")
if not isinstance(result, dict) or result.get("status") != "ok":
    raise SystemExit(f"invalid persisted operation result: {payload}")

print("OK operation persisted across rollout")
PY_VALIDATE_PERSISTED

echo
echo "== post-rollout container status =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pod "$new_pod" \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" ready="}{.ready}{" restarts="}{.restartCount}{" waiting="}{.state.waiting.reason}{" terminated="}{.state.terminated.reason}{"\n"}{end}'

echo
echo "OK platform-dashboard operations PVC persistence smoke"
