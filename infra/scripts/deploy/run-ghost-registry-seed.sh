#!/usr/bin/env bash
set -euo pipefail

KUBECONFIG_PATH="${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
NS="project-ghost-registry"
JOB="ghost-registry-seed"
MANIFEST="infra/k3s/projects/project-ghost-registry/jobs/seed-job.yaml"
FORCE="${FORCE:-0}"

echo "== detect current extension count =="
POD="$(kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" get pod -l app.kubernetes.io/name=ghost-registry -o jsonpath='{.items[0].metadata.name}')"

COUNT="$(
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" exec "$POD" -- /bin/sh -lc '
node - <<'"'"'NODE'"'"'
const Database = require("better-sqlite3");
const db = new Database("/data/registry.db", { readonly: true });
const row = db.prepare("select count(*) as c from extensions").get();
console.log(row.c);
NODE
' | tail -n 1 | tr -d '[:space:]'
)"

printf 'extensions=%s\n' "$COUNT"

if [ "$COUNT" != "0" ] && [ "$FORCE" != "1" ]; then
  echo "Seed aborted: registry already contains data."
  echo "Use FORCE=1 infra/scripts/deploy/run-ghost-registry-seed.sh only if you explicitly want to rerun the job."
  exit 3
fi

echo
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
pkill -f "kubectl --kubeconfig .* port-forward svc/ghost-registry 18080:3000" 2>/dev/null || true
kubectl --kubeconfig "$KUBECONFIG_PATH" -n "$NS" port-forward svc/ghost-registry 18080:3000 >/tmp/ghost-registry-portforward.log 2>&1 &
PF_PID=$!
trap 'kill $PF_PID >/dev/null 2>&1 || true' EXIT

python3 - <<'PY'
import time, urllib.request

for _ in range(20):
    try:
        with urllib.request.urlopen("http://127.0.0.1:18080/health", timeout=3):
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
