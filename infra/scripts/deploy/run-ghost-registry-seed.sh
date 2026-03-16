#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:-$HOME/.kube/config}"
NS="project-ghost-registry"
JOB="ghost-registry-seed"
MANIFEST="infra/k3s/projects/project-ghost-registry/jobs/seed-job.yaml"

echo "== delete previous job if present =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" delete job "$JOB" --ignore-not-found=true

echo
echo "== apply seed job =="
kubectl --kubeconfig "$KUBECONFIG_PATH" apply -f "$MANIFEST"

echo
echo "== wait for completion =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" wait --for=condition=complete "job/$JOB" --timeout=180s

echo
echo "== job logs =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" logs "job/$JOB"

echo
echo "== api quick check =="
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" port-forward svc/ghost-registry 18080:3000 >/tmp/ghost-registry-portforward.log 2>&1 &
PF_PID=$!
trap 'kill $PF_PID >/dev/null 2>&1 || true' EXIT

python3 - <<'PY'
import time, urllib.request

for _ in range(20):
    try:
        with urllib.request.urlopen("http://127.0.0.1:18080/health", timeout=3) as r:
            break
    except Exception:
        time.sleep(1)

for path in ["/health", "/api/extensions", "/api/categories"]:
    with urllib.request.urlopen("http://127.0.0.1:18080" + path, timeout=5) as r:
        body = r.read(2000).decode("utf-8", "replace")
        print(f"=== {path} [{r.status}] ===")
        print(body)
        print()
PY
