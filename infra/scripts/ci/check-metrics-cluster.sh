#!/usr/bin/env bash
# On a throwaway dev cluster: an app publishes its own metrics, the control plane hands them to
# Prometheus, shows them, and takes everything back when the contract no longer declares them.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/deploy/environment.sh
require_environment "${KUBECONFIG:?}"
[[ "$PAAS_ENV" == dev ]] || { echo "ERROR: only for the dev cluster" >&2; exit 1; }

NS=project-measured
fail() { echo "ERROR: $*" >&2; kubectl -n platform-observability logs deployment/prometheus --tail=15 >&2 || true; exit 1; }
control_plane() { kubectl -n platform-dashboard exec -i deployment/paas-control-plane -c paas-control-plane -- "$@"; }

echo "==> Prometheus alone, with its real rules and network policies"
kubectl kustomize infra/k3s/projects/platform-observability | python3 -c '
import sys, yaml
shared = ("Namespace", "ResourceQuota", "LimitRange", "NetworkPolicy")
print(yaml.safe_dump_all(d for d in yaml.safe_load_all(sys.stdin)
      if d and (d["kind"] in shared or "prometheus" in d["metadata"]["name"])))' | kubectl apply -f - >/dev/null
kubectl -n platform-observability rollout status deployment/prometheus --timeout=180s

contract() { # what follows the common part of the app
  python3 - "$1" <<'PY'
import sys, yaml
code = """
import http.server
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200); self.end_headers()
        self.wfile.write(b"jobs{queue=\\"mail\\"} 7\\nundeclared 1\\n" if self.path == "/metrics" else b"ok")
import threading
threading.Thread(target=http.server.HTTPServer(("", 9100), H).serve_forever).start()
http.server.HTTPServer(("", 8080), H).serve_forever()
"""
app = {"name": "measured", "image": "python:3.12-alpine", "port": 8080, "healthPath": "/", "replicas": 2,
       "service": {"port": 80}, "command": ["python", "-c", code]}
if sys.argv[1] == "with":
    app["metrics"] = {"port": 9100, "charts": [{"title": "Missions", "metric": "jobs", "by": "queue",
                                                "alert": {"above": 1000}}]}
print(yaml.safe_dump({"name": "measured", "apps": [app]}))
PY
}

deploy() {
  contract "$1" | control_plane python3 /platform/control-plane/scripts/import-project.py | grep -q '"contractRegistered": true' \
    || fail "the contract was not registered"
  control_plane python3 - <<'PY'
import json, subprocess, time, urllib.request
def call(method, path):
    token = subprocess.check_output(["python3", "/platform/control-plane/scripts/issue-token.py"], text=True).strip()
    request = urllib.request.Request(f"http://127.0.0.1:8787{path}", method=method, data=b"{}" if method == "POST" else None,
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request, timeout=30))
operation, end = call("POST", "/v1/projects/measured/deploy?mode=operation"), time.time() + 240
while operation.get("status") not in ("succeeded", "failed") and time.time() < end:
    time.sleep(3)
    operation = call("GET", f"/v1/operations/{operation['operationId']}")
text = json.dumps(operation)
if operation.get("status") != "succeeded" or "WARNING" in text:
    raise SystemExit(text[-3000:])
PY
}

charts() {
  control_plane python3 - <<'PY'
import subprocess, urllib.request
token = subprocess.check_output(["python3", "/platform/control-plane/scripts/issue-token.py"], text=True).strip()
print(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8787/v1/apps/measured/charts",
      headers={"Authorization": f"Bearer {token}"}), timeout=30).read().decode())
PY
}

echo "==> The metrics of both instances are added up"
deploy with
started=$SECONDS
until answer="$(charts)" && python3 -c '
import json, sys
a = json.loads(sys.argv[1])
series = a["charts"][0]["series"] if a["charts"] else []
sys.exit(not (a["state"] == "ok" and series and series[0]["label"] == "mail" and series[0]["values"][-1][1] == "14"))' "$answer"; do
  (( SECONDS - started < 240 )) || fail "no complete measure: $answer"
  sleep 5
done
echo "ok 14 jobs after $((SECONDS - started)) s"

echo "==> Only Prometheus reaches the port"
address="$(kubectl -n "$NS" get pods -o jsonpath='{.items[0].status.podIP}')"
kubectl create namespace metrics-check
kubectl -n metrics-check run probe --image=busybox:1.37 --restart=Never --command -- sh -c \
  "sleep 3; nc -z -w 4 $address 9100 && echo open || echo closed"
kubectl -n metrics-check wait --for=jsonpath='{.status.phase}'=Succeeded pod/probe --timeout=90s
[[ "$(kubectl -n metrics-check logs probe)" == closed ]] || fail "another namespace reads the metrics"

echo "==> Without the declaration, nothing stays"
deploy without
[[ -z "$(kubectl -n platform-observability get configmap prometheus-apps -o jsonpath='{.data}')" ]] || fail "Prometheus still has the metrics"
[[ -z "$(kubectl -n "$NS" get service,networkpolicy -o name | grep paas-metrics || true)" ]] || fail "the access is still open"

kubectl delete namespace metrics-check "$NS" --wait=false
echo "OK: an app shows its own metrics, and only its own."
