#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:-$HOME/.kube/config}"
NS="${PAAS_DASHBOARD_NAMESPACE:-platform-dashboard}"
DEPLOY="${PAAS_DASHBOARD_DEPLOYMENT:-paas-dashboard}"
APP_CONTAINER="${PAAS_DASHBOARD_APP_CONTAINER:-paas-dashboard}"
WORKER_CONTAINER="${PAAS_DASHBOARD_WORKER_CONTAINER:-paas-control-plane-operations-worker}"
SELECTOR="${PAAS_DASHBOARD_SELECTOR:-app.kubernetes.io/name=paas-dashboard}"

echo "== ensure dashboard deployment exists =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$DEPLOY" >/dev/null

echo
echo "== wait for dashboard rollout =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$DEPLOY" --timeout=180s

echo
echo "== inspect deployment containers =="
containers="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$DEPLOY" \
    -o jsonpath='{range .spec.template.spec.containers[*]}{.name}{"\n"}{end}'
)"

printf '%s\n' "$containers"

if ! grep -Fxq "$APP_CONTAINER" <<<"$containers"; then
  echo "ERROR: missing app container: $APP_CONTAINER" >&2
  exit 1
fi

if ! grep -Fxq "$WORKER_CONTAINER" <<<"$containers"; then
  echo "ERROR: missing worker container: $WORKER_CONTAINER" >&2
  exit 1
fi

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
echo "== inspect container readiness/restarts =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pod "$pod" \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" ready="}{.ready}{" restarts="}{.restartCount}{" waiting="}{.state.waiting.reason}{" terminated="}{.state.terminated.reason}{"\n"}{end}'

python3 - "$KUBECONFIG_PATH" "$NS" "$pod" "$APP_CONTAINER" "$WORKER_CONTAINER" <<'PY'
from __future__ import annotations

import json
import subprocess
import sys

kubeconfig, ns, pod, app_container, worker_container = sys.argv[1:]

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

for name in [app_container, worker_container]:
    status = statuses.get(name)
    if not status:
        raise SystemExit(f"missing container status: {name}")

    waiting = (status.get("state") or {}).get("waiting") or {}
    terminated = (status.get("state") or {}).get("terminated") or {}

    if waiting.get("reason") in {"CrashLoopBackOff", "ImagePullBackOff", "ErrImagePull", "CreateContainerConfigError"}:
        raise SystemExit(f"{name} unhealthy waiting reason: {waiting}")

    if terminated.get("reason") not in {None, "", "Completed"}:
        raise SystemExit(f"{name} unhealthy terminated reason: {terminated}")

    if not status.get("ready"):
        raise SystemExit(f"{name} is not ready: {status}")

print("OK container statuses")
PY

echo
echo "== verify worker runtime files in worker container =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec "$pod" -c "$WORKER_CONTAINER" -- \
  sh -lc '
    set -eu
    test -x /platform/control-plane/scripts/operations-worker.py
    test -f /platform/control-plane/src/paas_control_plane/operation_store.py
    test -d /platform/.paas/operations
    python3 - <<'"'"'PY'"'"'
import sys
from pathlib import Path

sys.path.insert(0, "/platform/control-plane/src")
from paas_control_plane.operation_store import list_operations_json  # noqa: E402

payload = list_operations_json(Path("/platform"), limit=1)
assert isinstance(payload, dict), payload
print("worker runtime import OK")
PY
  '

echo
echo "== worker logs tail =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" logs "$pod" -c "$WORKER_CONTAINER" --tail=80 | tee /tmp/platform-dashboard-worker-runtime.log

if grep -Ei 'Traceback|CrashLoopBackOff|ModuleNotFoundError|ImportError|Permission denied' /tmp/platform-dashboard-worker-runtime.log >/dev/null; then
  echo "ERROR: suspicious worker log detected" >&2
  exit 1
fi

echo
echo "OK platform-dashboard operations worker runtime smoke"
