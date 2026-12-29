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
echo "== wait for dashboard rollout =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$DASHBOARD_DEPLOY" --timeout=180s

echo
echo "== wait for worker rollout =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" rollout status "deployment/$WORKER_DEPLOY" --timeout=180s

echo
echo "== inspect dashboard containers =="
dashboard_containers="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$DASHBOARD_DEPLOY" \
    -o jsonpath='{range .spec.template.spec.containers[*]}{.name}{"\n"}{end}'
)"
printf '%s\n' "$dashboard_containers"

if ! grep -Fxq "$APP_CONTAINER" <<<"$dashboard_containers"; then
  echo "ERROR: missing dashboard app container: $APP_CONTAINER" >&2
  exit 1
fi

if grep -Fxq "$WORKER_CONTAINER" <<<"$dashboard_containers"; then
  echo "ERROR: worker must not remain sidecar in dashboard deployment: $WORKER_CONTAINER" >&2
  exit 1
fi

echo
echo "== inspect worker containers =="
worker_containers="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$WORKER_DEPLOY" \
    -o jsonpath='{range .spec.template.spec.containers[*]}{.name}{"\n"}{end}'
)"
printf '%s\n' "$worker_containers"

if ! grep -Fxq "$WORKER_CONTAINER" <<<"$worker_containers"; then
  echo "ERROR: missing standalone worker container: $WORKER_CONTAINER" >&2
  exit 1
fi

worker_image="$(
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get deploy "$WORKER_DEPLOY" \
    -o jsonpath='{.spec.template.spec.containers[?(@.name=="paas-control-plane-operations-worker")].image}'
)"
echo "worker_image=$worker_image"

if [[ "$worker_image" != "ghcr.io/lamallamadel/paas-control-plane:dev" ]]; then
  echo "ERROR: worker must use dedicated control-plane image, got: $worker_image" >&2
  exit 1
fi

select_pod() {
  local selector="$1"
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -l "$selector" \
    -o jsonpath='{range .items[?(@.status.phase=="Running")]}{.metadata.name}{"\n"}{end}' \
    | head -n 1
}

echo
echo "== select running dashboard pod =="
dashboard_pod="$(select_pod "$DASHBOARD_SELECTOR")"
if [[ -z "$dashboard_pod" ]]; then
  echo "ERROR: no running dashboard pod found for selector $DASHBOARD_SELECTOR" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -l "$DASHBOARD_SELECTOR" -o wide >&2 || true
  exit 1
fi
echo "dashboard_pod=$dashboard_pod"

echo
echo "== select running worker pod =="
worker_pod="$(select_pod "$WORKER_SELECTOR")"
if [[ -z "$worker_pod" ]]; then
  echo "ERROR: no running worker pod found for selector $WORKER_SELECTOR" >&2
  kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pods -l "$WORKER_SELECTOR" -o wide >&2 || true
  exit 1
fi
echo "worker_pod=$worker_pod"

echo
echo "== inspect pod readiness/restarts =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pod "$dashboard_pod" \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" ready="}{.ready}{" restarts="}{.restartCount}{" waiting="}{.state.waiting.reason}{" terminated="}{.state.terminated.reason}{"\n"}{end}'
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pod "$worker_pod" \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" ready="}{.ready}{" restarts="}{.restartCount}{" waiting="}{.state.waiting.reason}{" terminated="}{.state.terminated.reason}{"\n"}{end}'

python3 - "$KUBECONFIG_PATH" "$NS" "$dashboard_pod" "$APP_CONTAINER" "$worker_pod" "$WORKER_CONTAINER" <<'PY'
from __future__ import annotations

import json
import subprocess
import sys

kubeconfig, ns, dashboard_pod, app_container, worker_pod, worker_container = sys.argv[1:]


def assert_ready(pod: str, container: str) -> None:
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
    status = statuses.get(container)
    if not status:
        raise SystemExit(f"missing container status: {pod}/{container}")

    waiting = (status.get("state") or {}).get("waiting") or {}
    terminated = (status.get("state") or {}).get("terminated") or {}

    if waiting.get("reason") in {"CrashLoopBackOff", "ImagePullBackOff", "ErrImagePull", "CreateContainerConfigError"}:
        raise SystemExit(f"{pod}/{container} unhealthy waiting reason: {waiting}")

    if terminated.get("reason") not in {None, "", "Completed"}:
        raise SystemExit(f"{pod}/{container} unhealthy terminated reason: {terminated}")

    if not status.get("ready"):
        raise SystemExit(f"{pod}/{container} is not ready: {status}")


assert_ready(dashboard_pod, app_container)
assert_ready(worker_pod, worker_container)
print("OK standalone worker and dashboard containers ready")
PY

echo
echo "== verify worker runtime files in standalone worker pod =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec "$worker_pod" -c "$WORKER_CONTAINER" -- \
  sh -lc '
    set -eu
    test -x /platform/control-plane/scripts/operations-worker.py
    test -f /platform/control-plane/src/paas_control_plane/operation_store.py
    python3 - <<'"'"'PY'"'"'
import sys
from pathlib import Path

sys.path.insert(0, "/platform/control-plane/src")
from paas_control_plane.operation_store import list_operations_json  # noqa: E402

payload = list_operations_json(Path("/platform"), limit=1)
assert isinstance(payload, dict), payload
import pg8000  # noqa: F401

print("worker runtime import OK")
print("worker postgres driver pg8000 OK")
PY
  '

echo
echo "== worker logs tail =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" logs "$worker_pod" -c "$WORKER_CONTAINER" --tail=80 | tee /tmp/platform-dashboard-worker-runtime.log

if grep -Ei 'Traceback|CrashLoopBackOff|ModuleNotFoundError|ImportError|Permission denied' /tmp/platform-dashboard-worker-runtime.log >/dev/null; then
  echo "ERROR: suspicious worker log detected" >&2
  exit 1
fi

echo
echo "OK platform-dashboard operations worker runtime smoke"
