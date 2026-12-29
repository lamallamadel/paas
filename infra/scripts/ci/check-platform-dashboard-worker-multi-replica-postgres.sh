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
OPERATION_COUNT="${PAAS_MULTI_WORKER_OPERATION_COUNT:-8}"

echo "== ensure deployments exist =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$CONTROL_PLANE_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$WORKER_DEPLOY" >/dev/null
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$DASHBOARD_DEPLOY" >/dev/null

echo
echo "== wait for rollouts =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$CONTROL_PLANE_DEPLOY" --timeout=240s
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$WORKER_DEPLOY" --timeout=240s
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$DASHBOARD_DEPLOY" --timeout=240s

echo
echo "== verify worker desired replicas =="
worker_replicas="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$WORKER_DEPLOY" -o jsonpath='{.spec.replicas}'
)"
echo "worker_replicas=$worker_replicas"
if [[ "$worker_replicas" != "2" ]]; then
  echo "ERROR: expected worker replicas=2, got $worker_replicas" >&2
  exit 1
fi

echo
echo "== wait for two ready worker pods =="
worker_pods=""
for _ in $(seq 1 60); do
  worker_pods="$(
    kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods \
      -l app.kubernetes.io/name=paas-control-plane-operations-worker \
      -o jsonpath='{range .items[?(@.status.phase=="Running")]}{.metadata.name}{"\n"}{end}' \
      | sort
  )"
  ready_count="$(
    for pod in $worker_pods; do
      kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pod "$pod" \
        -o jsonpath='{range .status.containerStatuses[*]}{.ready}{"\n"}{end}' \
        | grep -c '^true$' || true
    done | awk '{s+=$1} END{print s+0}'
  )"
  pod_count="$(printf '%s\n' "$worker_pods" | sed '/^$/d' | wc -l | tr -d ' ')"
  echo "worker_pod_count=$pod_count ready_count=$ready_count"
  if [[ "$pod_count" -ge 2 && "$ready_count" -ge 2 ]]; then
    break
  fi
  sleep 2
done

if [[ "$(printf '%s\n' "$worker_pods" | sed '/^$/d' | wc -l | tr -d ' ')" -lt 2 ]]; then
  echo "ERROR: expected at least two running worker pods" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -o wide >&2 || true
  exit 1
fi

printf '%s\n' "$worker_pods" | tee /tmp/platform-dashboard-worker-pods.txt

echo
echo "== verify worker pods do not mount RWO operations PVC =="
for pod in $worker_pods; do
  pod_json="$(
    kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pod "$pod" -o json
  )"
  POD_NAME="$pod" POD_JSON="$pod_json" python3 - <<'PY_POD'
import json
import os

payload = json.loads(os.environ["POD_JSON"])
pod = os.environ["POD_NAME"]

volumes = payload.get("spec", {}).get("volumes", [])
if any(v.get("name") == "operations-store" for v in volumes):
    raise SystemExit(f"{pod} still has operations-store volume")

for container in payload.get("spec", {}).get("containers", []):
    for mount in container.get("volumeMounts", []):
        if mount.get("mountPath") == "/operations":
            raise SystemExit(f"{pod}/{container.get('name')} still mounts /operations")

print(f"{pod}: OK no RWO operations mount")
PY_POD
done

echo
echo "== select dashboard pod =="
dashboard_pod="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods \
    -l app.kubernetes.io/name=paas-dashboard \
    -o jsonpath='{range .items[?(@.status.phase=="Running")]}{.metadata.name}{"\n"}{end}' \
    | head -n 1
)"
if [[ -z "$dashboard_pod" ]]; then
  echo "ERROR: no running dashboard pod found" >&2
  exit 1
fi
echo "dashboard_pod=$dashboard_pod"

since_time="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
echo "since_time=$since_time"

echo
echo "== create operations through control-plane API =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$dashboard_pod" -c paas-dashboard -- \
  env CONTROL_PLANE_TOKEN="$(control_plane_token)" python3 - "$CONTROL_PLANE_URL" "$OPERATION_COUNT" <<'PY_CREATE_OPS' | tee /tmp/platform-dashboard-multi-worker-created.json
import json
import os
import sys
import urllib.request

base = sys.argv[1].rstrip("/")
opener = urllib.request.build_opener()
opener.addheaders = [("Authorization", "Bearer " + os.environ["CONTROL_PLANE_TOKEN"])]
urllib.request.install_opener(opener)
count = int(sys.argv[2])

ids = []
for _ in range(count):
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
    ids.append(created["operationId"])

print(json.dumps({"operationIds": ids}, sort_keys=True))
PY_CREATE_OPS

echo
echo "== wait for all operations to succeed =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec -i "$dashboard_pod" -c paas-dashboard -- \
  env CONTROL_PLANE_TOKEN="$(control_plane_token)" python3 - "$CONTROL_PLANE_URL" "$(cat /tmp/platform-dashboard-multi-worker-created.json)" <<'PY_WAIT_OPS' | tee /tmp/platform-dashboard-multi-worker-final.json
import json
import os
import sys
import time
import urllib.request

base = sys.argv[1].rstrip("/")
opener = urllib.request.build_opener()
opener.addheaders = [("Authorization", "Bearer " + os.environ["CONTROL_PLANE_TOKEN"])]
urllib.request.install_opener(opener)
operation_ids = json.loads(sys.argv[2])["operationIds"]

finals = {}
for _ in range(60):
    all_done = True
    for operation_id in operation_ids:
        with urllib.request.urlopen(f"{base}/v1/operations/{operation_id}", timeout=20) as response:
            payload = json.loads(response.read().decode())
        finals[operation_id] = payload
        if payload.get("status") not in {"succeeded", "failed"}:
            all_done = False
    summary = {op: finals[op].get("status") for op in operation_ids}
    print(f"statuses={summary}", file=sys.stderr)
    if all_done:
        break
    time.sleep(2)

failed = [op for op, payload in finals.items() if payload.get("status") != "succeeded"]
if failed:
    raise SystemExit(f"operations failed or pending: {json.dumps({op: finals[op] for op in failed}, sort_keys=True)}")

leases = {op: finals[op].get("leaseWorkerId") for op in operation_ids}
if any(not worker for worker in leases.values()):
    raise SystemExit(f"missing lease worker ids: {json.dumps(finals, sort_keys=True)}")

print(json.dumps({"operationIds": operation_ids, "leases": leases, "finals": finals}, sort_keys=True))
PY_WAIT_OPS

echo
echo "== verify leases belong to running worker pods =="
python3 - <<'PY_VERIFY_LEASES'
import json
from pathlib import Path

worker_pods = set(Path("/tmp/platform-dashboard-worker-pods.txt").read_text().split())
payload = json.loads(Path("/tmp/platform-dashboard-multi-worker-final.json").read_text())
leases = payload["leases"]

invalid = {op: worker for op, worker in leases.items() if worker not in worker_pods}
if invalid:
    raise SystemExit(f"leases not held by current worker pods: {invalid}; worker_pods={sorted(worker_pods)}")

distribution: dict[str, int] = {}
for worker in leases.values():
    distribution[worker] = distribution.get(worker, 0) + 1

print(f"lease_distribution={distribution}")
PY_VERIFY_LEASES

echo
echo
echo "== collect worker logs as diagnostic evidence only =="
rm -rf /tmp/platform-dashboard-multi-worker-logs
mkdir -p /tmp/platform-dashboard-multi-worker-logs

for pod in $worker_pods; do
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" logs "$pod" -c paas-control-plane-operations-worker --since-time="$since_time" \
    >/tmp/platform-dashboard-multi-worker-logs/"$pod".log 2>/tmp/platform-dashboard-multi-worker-logs/"$pod".err || true
done

python3 - <<'PY_VERIFY_DB_AUTHORITATIVE'
import json
from pathlib import Path

created = json.loads(Path("/tmp/platform-dashboard-multi-worker-created.json").read_text())
final_payload = json.loads(Path("/tmp/platform-dashboard-multi-worker-final.json").read_text())
finals = final_payload["finals"]
leases = final_payload["leases"]

operation_ids = created["operationIds"]
if set(operation_ids) != set(finals):
    raise SystemExit(f"final operation set mismatch: expected={operation_ids} actual={sorted(finals)}")

bad = {}
for operation_id in operation_ids:
    final = finals[operation_id]
    lease_worker = leases.get(operation_id)

    if final.get("status") != "succeeded":
        bad[operation_id] = {"error": "not succeeded", "final": final}
        continue

    if final.get("operationId") != operation_id:
        bad[operation_id] = {"error": "wrong operation id", "final": final}
        continue

    if not lease_worker or final.get("leaseWorkerId") != lease_worker:
        bad[operation_id] = {
            "error": "missing or inconsistent leaseWorkerId",
            "lease": lease_worker,
            "final": final,
        }
        continue

    if not final.get("leaseAcquiredAt") or not final.get("leaseReleasedAt"):
        bad[operation_id] = {"error": "missing lease timestamps", "final": final}
        continue

    result = final.get("result")
    if not isinstance(result, dict) or result.get("status") != "ok":
        bad[operation_id] = {"error": "invalid result", "final": final}

if bad:
    raise SystemExit(f"invalid DB-backed multi-worker operation state: {bad}")

log_dir = Path("/tmp/platform-dashboard-multi-worker-logs")
pod_logs = {
    path.name.removesuffix(".log"): path.read_text(errors="replace")
    for path in log_dir.glob("*.log")
}
log_mentions = {
    operation_id: sorted(pod for pod, content in pod_logs.items() if operation_id in content)
    for operation_id in operation_ids
}

print(f"log_mentions_diagnostic={log_mentions}")
print("OK DB-backed multi-worker operation states are authoritative")
PY_VERIFY_DB_AUTHORITATIVE

echo
echo "OK platform-dashboard postgres multi-worker smoke"
