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

echo "== ensure control-plane, worker, dashboard and postgres secret exist =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$CONTROL_PLANE_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$WORKER_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$DASHBOARD_DEPLOY" >/dev/null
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

dashboard_pod="$(select_pod 'app.kubernetes.io/name=paas-dashboard')"
if [[ -z "$dashboard_pod" ]]; then
  echo "ERROR: no running dashboard pod found" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -o wide >&2 || true
  exit 1
fi
echo "dashboard_pod=$dashboard_pod"

echo
echo "== create operation through control-plane API =="
operation_id="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$dashboard_pod" -c paas-dashboard -- \
    env CONTROL_PLANE_TOKEN="$(control_plane_token)" python3 - "$CONTROL_PLANE_URL" <<'PY_CREATE'
import json
import os
import sys
import urllib.request

base = sys.argv[1].rstrip("/")
opener = urllib.request.build_opener()
opener.addheaders = [("Authorization", "Bearer " + os.environ["CONTROL_PLANE_TOKEN"])]
urllib.request.install_opener(opener)
payload = {
    "type": "platform.restart",
    "target": {"name": "paas-dashboard"},
    "params": {"dryRun": True},
    "execution": "async",
}
req = urllib.request.Request(
    f"{base}/v1/operations",
    data=json.dumps(payload).encode(),
    headers={"content-type": "application/json"},
    method="POST",
)
with urllib.request.urlopen(req, timeout=20) as response:
    created = json.loads(response.read().decode())
if created.get("status") != "accepted":
    raise SystemExit(f"expected accepted operation: {created}")
print(created["operationId"])
PY_CREATE
)"
echo "operation_id=$operation_id"

echo
echo "== wait for operation success =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$dashboard_pod" -c paas-dashboard -- \
  env CONTROL_PLANE_TOKEN="$(control_plane_token)" python3 - "$CONTROL_PLANE_URL" "$operation_id" <<'PY_WAIT'
import json
import os
import sys
import time
import urllib.request

base = sys.argv[1].rstrip("/")
opener = urllib.request.build_opener()
opener.addheaders = [("Authorization", "Bearer " + os.environ["CONTROL_PLANE_TOKEN"])]
urllib.request.install_opener(opener)
operation_id = sys.argv[2]
final = None
for _ in range(40):
    with urllib.request.urlopen(f"{base}/v1/operations/{operation_id}", timeout=20) as response:
        final = json.loads(response.read().decode())
    print(f"status={final.get('status')}")
    if final.get("status") in {"succeeded", "failed"}:
        break
    time.sleep(2)
if not final or final.get("status") != "succeeded":
    raise SystemExit(f"operation did not succeed: {final}")
print(json.dumps(final, sort_keys=True))
PY_WAIT

echo
echo "== restart control-plane and worker to prove Postgres persistence =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout restart "deployment/$CONTROL_PLANE_DEPLOY"
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout restart "deployment/$WORKER_DEPLOY"
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$CONTROL_PLANE_DEPLOY" --timeout=240s
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$WORKER_DEPLOY" --timeout=240s

dashboard_pod="$(select_pod 'app.kubernetes.io/name=paas-dashboard')"

echo
echo "== verify operation persisted after control-plane/worker rollout =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$dashboard_pod" -c paas-dashboard -- \
  env CONTROL_PLANE_TOKEN="$(control_plane_token)" python3 - "$CONTROL_PLANE_URL" "$operation_id" <<'PY_VERIFY'
import json
import os
import sys
import urllib.request

base = sys.argv[1].rstrip("/")
opener = urllib.request.build_opener()
opener.addheaders = [("Authorization", "Bearer " + os.environ["CONTROL_PLANE_TOKEN"])]
urllib.request.install_opener(opener)
operation_id = sys.argv[2]
with urllib.request.urlopen(f"{base}/v1/operations/{operation_id}", timeout=20) as response:
    final = json.loads(response.read().decode())
if final.get("operationId") != operation_id:
    raise SystemExit(f"wrong operation id after rollout: {final}")
if final.get("status") != "succeeded":
    raise SystemExit(f"operation not persisted as succeeded after rollout: {final}")
if not final.get("leaseWorkerId"):
    raise SystemExit(f"missing lease worker after rollout: {final}")
print("OK operation persisted across control-plane/worker rollout")
print(json.dumps(final, sort_keys=True))
PY_VERIFY

echo
echo "OK platform-dashboard postgres operation persistence smoke"
