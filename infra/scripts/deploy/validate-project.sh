#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

if [[ $# -lt 1 ]]; then
  echo "Usage: bash infra/scripts/deploy/validate-project.sh <project-dir-name> [kubeconfig-path]" >&2
  exit 1
fi

PROJECT_NAME="$1"
KUBECONFIG_PATH="${2:-${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}}"
PROJECT_DIR="infra/k3s/projects/${PROJECT_NAME}"

if [[ ! -d "$PROJECT_DIR" ]]; then
  echo "ERROR: project directory not found: $PROJECT_DIR" >&2
  exit 1
fi

if [[ ! -f "$KUBECONFIG_PATH" ]]; then
  echo "ERROR: kubeconfig not found: $KUBECONFIG_PATH" >&2
  exit 1
fi

if [[ ! -f "$PROJECT_DIR/namespace.yaml" ]]; then
  echo "ERROR: missing namespace.yaml in $PROJECT_DIR" >&2
  exit 1
fi

NAMESPACE="$(python3 - <<PY
from pathlib import Path
import yaml
p = Path(r"$PROJECT_DIR/namespace.yaml")
doc = yaml.safe_load(p.read_text())
print(doc["metadata"]["name"])
PY
)"

echo "==> Validating project $PROJECT_NAME in namespace $NAMESPACE"

echo
echo "===== NAMESPACE ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl get ns "$NAMESPACE" -o name

echo
echo "===== ALL RESOURCES ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get all

echo
echo "===== INGRESS ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get ingress || true

echo
echo "===== PVC ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get pvc || true

echo
echo "===== TRAEFIK MIDDLEWARES ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get middleware 2>/dev/null || echo "No Traefik Middleware resources found."

echo
echo "===== EVENTS (last 30) ====="
KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get events --sort-by=.lastTimestamp | tail -n 30 || true

echo
echo "===== POD HEALTH ====="
python3 - <<PYH
import json
import os
import subprocess
import sys

namespace = r"$NAMESPACE"
env = dict(os.environ)
env["KUBECONFIG"] = r"$KUBECONFIG_PATH"

raw = subprocess.check_output(
    ["kubectl", "-n", namespace, "get", "pods", "-o", "json"],
    env=env,
    text=True,
)
doc = json.loads(raw)
items = doc.get("items", [])

if not items:
    print("No pods found.")
    sys.exit(0)

bad = []

for item in items:
    name = item["metadata"]["name"]
    phase = item.get("status", {}).get("phase")
    owner_refs = item.get("metadata", {}).get("ownerReferences", [])
    owner_kinds = {r.get("kind") for r in owner_refs}

    if "Job" in owner_kinds and phase == "Succeeded":
        print(f"{name}: Succeeded [OK]")
        continue

    statuses = item.get("status", {}).get("containerStatuses", [])
    ready = all(s.get("ready", False) for s in statuses) if statuses else False

    if phase == "Running" and ready:
        print(f"{name}: Running/Ready [OK]")
        continue

    if phase == "Succeeded":
        print(f"{name}: Succeeded [OK]")
        continue

    print(f"{name}: phase={phase} ready={ready} [UNHEALTHY]")
    bad.append(name)

if bad:
    print("Unhealthy pods detected:", ", ".join(bad), file=sys.stderr)
    sys.exit(1)
PYH

echo
echo "===== ROLLOUT STATUS ====="
if KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get deploy >/dev/null 2>&1; then
  while read -r deploy_name; do
    [[ -z "$deploy_name" ]] && continue
    echo "--- deployment/$deploy_name"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" rollout status "deployment/$deploy_name" --timeout=120s || true
  done < <(KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get deploy -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}')
fi

echo
echo "===== INGRESS HOST SMOKE ====="
python3 - <<PY2
import json
import os
import socket
import subprocess
import sys
import urllib.request
import urllib.error

kubeconfig = r"$KUBECONFIG_PATH"
namespace = r"$NAMESPACE"

env = dict(os.environ)
env["KUBECONFIG"] = kubeconfig

def fetch_json(args):
    raw = subprocess.check_output(args, env=env, text=True)
    return json.loads(raw)

def try_http(url, host_header=None):
    req = urllib.request.Request(url, method="GET")
    if host_header:
        req.add_header("Host", host_header)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status, f"HTTP {resp.status}"
    except urllib.error.HTTPError as e:
        return e.code, f"HTTP {e.code}"
    except Exception as e:
        return None, f"ERROR {e}"

def expected_statuses(project_name):
    if project_name in {"project-ghost-registry", "project-ghost-deployments"}:
        return {401}
    return {200}

project_name = r"$PROJECT_NAME"
expected = expected_statuses(project_name)

try:
    ingress_data = fetch_json(["kubectl", "-n", namespace, "get", "ingress", "-o", "json"])
except subprocess.CalledProcessError:
    print("No ingress data available.")
    sys.exit(0)

items = ingress_data.get("items", [])
if not items:
    print("No ingress resources found.")
    sys.exit(0)

traefik_ips = []
try:
    svc = fetch_json(["kubectl", "-n", "kube-system", "get", "svc", "traefik", "-o", "json"])
    ingress_list = svc.get("status", {}).get("loadBalancer", {}).get("ingress", [])
    for entry in ingress_list:
        ip = entry.get("ip")
        if ip:
            traefik_ips.append(ip)
except Exception:
    pass

for item in items:
    name = item["metadata"]["name"]
    rules = item.get("spec", {}).get("rules", [])
    if not rules:
        print(f"{name}: no host rules")
        continue

    for rule in rules:
        host = rule.get("host")
        if not host:
            print(f"{name}: rule without host")
            continue

        # direct hostname test
        direct_code, direct_text = try_http(f"http://{host}")
        direct_ok = direct_code in expected
        print(f"{name}: direct {host} -> {direct_text} (expected {sorted(expected)}) [{'OK' if direct_ok else 'UNEXPECTED'}]")

        # fallback via Traefik IP + Host header
        if traefik_ips:
            for ip in traefik_ips:
                via_code, via_text = try_http(f"http://{ip}", host_header=host)
                via_ok = via_code in expected
                print(f"{name}: via {ip} Host={host} -> {via_text} (expected {sorted(expected)}) [{'OK' if via_ok else 'UNEXPECTED'}]")
        else:
            print(f"{name}: no traefik load balancer IP found for fallback test")
PY2

echo
echo "===== PROJECT-SPECIFIC SMOKE ====="
case "$PROJECT_NAME" in
  project-ghost-registry)
    bash infra/scripts/ci/check-ghost-registry-api.sh
    ;;
  project-ghost-deployments)
    bash infra/scripts/ci/check-ghost-deployments-api.sh
    ;;
  platform-shared)
    bash infra/scripts/smoke/platform-shared.sh
    ;;
  platform-observability)
    bash infra/scripts/ci/check-platform-observability-prometheus.sh
    # Dev only: the dashboard is the interface of the staging.
    if [[ "${PAAS_ENV:-}" == "dev" ]]; then
      bash infra/scripts/ci/check-platform-observability-grafana.sh
    fi
    bash infra/scripts/ci/check-platform-observability-loki.sh
    ;;
  platform-dashboard)
    bash infra/scripts/ci/check-platform-dashboard-ui.sh
    ;;
  ghost-gateway)
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$NAMESPACE" get middleware
    ;;
  *)
    echo "No project-specific smoke for $PROJECT_NAME"
    ;;
esac
