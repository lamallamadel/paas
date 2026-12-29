#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
NS="${PAAS_DASHBOARD_NAMESPACE:-platform-dashboard}"
CONTROL_PLANE_DEPLOY="${PAAS_CONTROL_PLANE_DEPLOYMENT:-paas-control-plane}"
WORKER_DEPLOY="${PAAS_OPERATIONS_WORKER_DEPLOYMENT:-paas-control-plane-operations-worker}"
DASHBOARD_DEPLOY="${PAAS_DASHBOARD_DEPLOYMENT:-paas-dashboard}"
CONTROL_PLANE_URL="${PAAS_CONTROL_PLANE_URL:-http://paas-control-plane.platform-dashboard.svc.cluster.local:8787}"

# Short-lived operator token, issued inside the control-plane pod.
control_plane_token() {
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec deploy/paas-control-plane -c paas-control-plane -- \
    python3 /platform/control-plane/scripts/issue-token.py
}

echo "== ensure deployments and service exist =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$CONTROL_PLANE_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$WORKER_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$DASHBOARD_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get svc paas-control-plane >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get secret paas-dashboard-postgres-secret >/dev/null

echo
echo "== wait for rollouts =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$CONTROL_PLANE_DEPLOY" --timeout=240s
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$WORKER_DEPLOY" --timeout=240s
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$DASHBOARD_DEPLOY" --timeout=240s

select_pod() {
  local selector="$1"
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -l "$selector" \
    -o jsonpath='{range .items[?(@.status.phase=="Running")]}{.metadata.name}{"\n"}{end}' \
    | head -n 1
}

control_plane_pod="$(select_pod 'app.kubernetes.io/name=paas-control-plane')"
worker_pods="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods     -l app.kubernetes.io/name=paas-control-plane-operations-worker     -o jsonpath='{range .items[?(@.status.phase=="Running")]}{.metadata.name}{"\n"}{end}'     | sort
)"
worker_pod="$(printf '%s\n' "$worker_pods" | sed '/^$/d' | head -n 1)"
dashboard_pod="$(select_pod 'app.kubernetes.io/name=paas-dashboard')"

if [[ -z "$control_plane_pod" || -z "$worker_pod" || -z "$dashboard_pod" ]]; then
  echo "ERROR: missing running pod" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -o wide >&2 || true
  exit 1
fi

echo "control_plane_pod=$control_plane_pod"
printf 'worker_pods=%s\n' "$(printf '%s' "$worker_pods" | paste -sd ',' -)"
echo "dashboard_pod=$dashboard_pod"

echo
echo "== inspect backend env =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec "$control_plane_pod" -c paas-control-plane -- sh -lc '
  env | sort | grep -E "PAAS_OPERATION_STORE_BACKEND|PAAS_OPERATION_STORE_TABLE|PAAS_OPERATIONS_POSTGRES_HOST|PAAS_CONTROL_PLANE_URL|POSTGRES_" | sed -E "s/(POSTGRES_PASSWORD=).*/\1***REDACTED***/"
'
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec "$worker_pod" -c paas-control-plane-operations-worker -- sh -lc '
  env | sort | grep -E "PAAS_OPERATION_STORE_BACKEND|PAAS_OPERATION_STORE_TABLE|PAAS_OPERATIONS_POSTGRES_HOST|POSTGRES_" | sed -E "s/(POSTGRES_PASSWORD=).*/\1***REDACTED***/"
'
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec "$dashboard_pod" -c paas-dashboard -- sh -lc '
  env | sort | grep -E "PAAS_CONTROL_PLANE_URL|PAAS_OPERATION_STORE_BACKEND|POSTGRES_" || true
'

echo
echo "== control-plane health from dashboard pod =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$dashboard_pod" -c paas-dashboard -- \
  python3 - "$CONTROL_PLANE_URL" <<'PY_HEALTH'
import json
import sys
import urllib.request

base = sys.argv[1].rstrip("/")
with urllib.request.urlopen(f"{base}/health", timeout=10) as response:
    payload = json.loads(response.read().decode())
if payload.get("status") != "ok":
    raise SystemExit(f"invalid health payload: {payload}")
print("CONTROL_PLANE_HEALTH_OK")
PY_HEALTH

echo
echo "== create async operation through control-plane API and let worker reconcile through postgres =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$dashboard_pod" -c paas-dashboard -- \
  env CONTROL_PLANE_TOKEN="$(control_plane_token)" python3 - "$CONTROL_PLANE_URL" "$(printf '%s' "$worker_pods" | paste -sd ',' -)" <<'PY_OPERATION'
import json
import os
import sys
import time
import urllib.request

base = sys.argv[1].rstrip("/")
opener = urllib.request.build_opener()
opener.addheaders = [("Authorization", "Bearer " + os.environ["CONTROL_PLANE_TOKEN"])]
urllib.request.install_opener(opener)
expected_workers = {item for item in sys.argv[2].split(",") if item}

def request(method, path, payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(
        f"{base}{path}",
        data=data,
        headers={"content-type": "application/json"} if payload is not None else {},
        method=method,
    )
    with urllib.request.urlopen(req, timeout=20) as response:
        return response.status, json.loads(response.read().decode())

status, created = request(
    "POST",
    "/v1/operations",
    {
        "type": "platform.restart",
        "target": {"name": "paas-dashboard"},
        "params": {"dryRun": True},
        "execution": "async",
    },
)

if status != 202:
    raise SystemExit(f"create failed: {status} {created}")
if created.get("status") != "accepted":
    raise SystemExit(f"expected accepted: {created}")

operation_id = created.get("operationId")
if not isinstance(operation_id, str) or not operation_id.startswith("op_"):
    raise SystemExit(f"invalid operation id: {created}")

final = None
for _ in range(40):
    _, final = request("GET", f"/v1/operations/{operation_id}")
    print(f"status={final.get('status')}")
    if final.get("status") in {"succeeded", "failed"}:
        break
    time.sleep(2)

if not final or final.get("status") != "succeeded":
    raise SystemExit(f"operation did not succeed: {final}")

if final.get("leaseWorkerId") not in expected_workers:
    raise SystemExit(f"unexpected lease worker; expected one of={sorted(expected_workers)} final={final}")

result = final.get("result")
if not isinstance(result, dict) or result.get("status") != "ok":
    raise SystemExit(f"invalid operation result: {final}")

print("CONTROL_PLANE_POSTGRES_OPERATION_OK")
print(f"operation_id={operation_id}")
print(f"leaseWorkerId={final.get('leaseWorkerId')}")
PY_OPERATION

echo
echo "OK platform-dashboard control-plane postgres smoke"
