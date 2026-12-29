#!/usr/bin/env bash
# On a throwaway dev cluster: deploys the staging contract of Aether as docs/operations/AETHER.md
# says, with made up secrets, then uses it as a visitor, as a client and from inside.
# REGISTRY_PULL_CONFIG is a Docker config.json that can read its private images.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/deploy/environment.sh
require_environment "${KUBECONFIG:?}"
[[ "$PAAS_ENV" == dev ]] || { echo "ERROR: only for the dev cluster" >&2; exit 1; }
: "${REGISTRY_PULL_CONFIG:?}"

NS=project-aether HOST=aether.paas.vercite.ai
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
fail() { echo "ERROR: $*" >&2; exit 1; }
control_plane() { kubectl -n platform-dashboard exec -i deployment/paas-control-plane -c paas-control-plane -- "$@"; }

echo "==> Secrets"
kubectl create namespace "$NS"
export SERVICE_TOKEN="$(openssl rand -hex 32)" CLIENT_KEY="$(openssl rand -hex 32)"
python3 - "$NS" <<'PY' | kubectl apply -f -
import base64, hashlib, json, os, sys
def secret(namespace, name, values):
    return {"apiVersion": "v1", "kind": "Secret", "metadata": {"namespace": namespace, "name": name}, "stringData": values}
service, client = os.environ["SERVICE_TOKEN"], os.environ["CLIENT_KEY"]
accounts = [{"id": "trial", "sha256": hashlib.sha256(client.encode()).hexdigest(), "tier": "TEAM", "projects": {}}]
print(json.dumps({"apiVersion": "v1", "kind": "List", "items": [
    secret(sys.argv[1], "aether-server-secret", {
        "AETHER_ALLOWED_LOGINS": "nobody", "AETHER_SERVICE_TOKEN": service,
        "AETHER_TOKEN_KEY": base64.b64encode(os.urandom(32)).decode(),
        "AETHER_GITHUB_CLIENT_ID": "trial-client", "AETHER_GITHUB_CLIENT_SECRET": os.urandom(16).hex()}),
    secret(sys.argv[1], "aether-api-secret", {"AETHER_SERVICE_TOKEN": service, "AETHER_API_KEYS": json.dumps(accounts)}),
    secret("platform-dashboard", "registry-pull", {"config.json": os.environ["REGISTRY_PULL_CONFIG"]}),
]}))
PY
# The worker reads the credential when it starts.
kubectl -n platform-dashboard rollout restart deployment/paas-control-plane-operations-worker
kubectl -n platform-dashboard rollout status deployment/paas-control-plane-operations-worker --timeout=180s

echo "==> Import the contract, then deploy the project"
control_plane python3 /platform/control-plane/scripts/import-project.py < infra/platform-contract/staging/aether.project.yaml | tee "$WORK/import"
grep -q '"contractRegistered": true' "$WORK/import" || fail "the contract is not in the database"
control_plane python3 - <<'PY'
import json, subprocess, time, urllib.request
def call(method, path):
    token = subprocess.check_output(["python3", "/platform/control-plane/scripts/issue-token.py"], text=True).strip()
    request = urllib.request.Request(f"http://127.0.0.1:8787{path}", method=method, data=b"{}" if method == "POST" else None,
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request, timeout=30))
started = time.time()
operation = call("POST", "/v1/projects/aether/deploy?mode=operation")
while operation.get("status") not in ("succeeded", "failed") and time.time() - started < 900:
    time.sleep(5)
    operation = call("GET", f"/v1/operations/{operation['operationId']}")
print(f"{operation.get('status')} after {time.time() - started:.0f} s")
if operation.get("status") != "succeeded":
    raise SystemExit(json.dumps(operation, indent=1)[-3000:])
PY
kubectl -n "$NS" get pods -o wide
[[ "$(kubectl -n "$NS" get deployments -o name | wc -l)" == 7 ]] || fail "seven apps were expected"

echo "==> A visitor without an account"
visit() { curl -s --max-time 20 -H "Host: $HOST" "$@"; }
status() { visit -o /dev/null -w '%{http_code}' "$@"; }
expect() { # wanted, what, curl arguments
  local got; got="$(status "${@:3}")"
  [[ "$got" == "$1" ]] && echo "ok $got $2" || fail "$2: got $got, expected $1"
}
for _ in $(seq 20); do [[ "$(status http://localhost/)" != 200 ]] || break; sleep 2; done
[[ "$(visit http://localhost/)" == *"<script"* ]] || fail "the interface is not served"
echo "ok the interface is served"
expect 401 "conversations" http://localhost/api/conversations
expect 401 "conversations with the internal token, from outside" -H "Authorization: Bearer $SERVICE_TOKEN" http://localhost/api/conversations
expect 401 "compile" -X POST -H 'Content-Type: application/json' -d '{"source":"module {}"}' http://localhost/api/compile
websocket=(--http1.1 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==')
expect 401 "live channel" "${websocket[@]}" http://localhost/ws
expect 401 "gateway without a key" http://localhost/v1/models
location="$(visit -o /dev/null -w '%{redirect_url}' http://localhost/api/auth/github)"
[[ "$location" == https://github.com/login/oauth/authorize*"$HOST"* ]] || fail "the login does not lead to GitHub: $location"
echo "ok the login leads to GitHub, and back to $HOST"

echo "==> A client of the gateway compiles code, through four apps"
compiled="$(visit -X POST -H "X-Aether-Key: $CLIENT_KEY" -H 'Content-Type: application/json' -d '{"source":"module {}"}' http://localhost/v1/compile)"
echo "$compiled" | cut -c1-400
python3 -c 'import json, sys; sys.exit(json.loads(sys.argv[1]).get("status") != "valid")' "$compiled" || fail "the code was not compiled"

echo "==> Who can reach whom"
reach() { # app, url: prints the HTTP status, or "closed"
  kubectl -n "$NS" exec "deployment/$1" -- node -e '
    fetch(process.argv[1], { signal: AbortSignal.timeout(6000), redirect: "manual" })
      .then(r => console.log(r.status), () => console.log("closed"))' "$2"
}
check() { local got; got="$(reach "$1" "$2")"
  case "$3:$got" in open:closed|closed:[0-9]*) fail "$1 -> $2 is $got, expected $3" ;; *) echo "ok $1 -> $2 $got" ;; esac; }
for target in aether-governor:3004 aether-judge:3003 aether-mind:3001; do check aether-server "http://$target/health" open; done
check aether-mind http://aether-rag:3002/health open
check aether-api http://aether-server:3000/health open
check aether-api http://aether-rag:3002/health open
check aether-server https://api.github.com open
check aether-server https://kubernetes.default.svc closed
check aether-judge https://api.github.com closed
check aether-judge http://aether-server:3000/health closed
check aether-mind http://aether-governor:3004/health closed

echo "==> Data survives a restart"
inside() { # method, path, body
  kubectl -n "$NS" exec deployment/aether-server -- node -e '
    const [method, path, body] = process.argv.slice(1);
    fetch(`http://127.0.0.1:3000${path}`, { method, body: body || undefined, headers: {
      "Content-Type": "application/json", Authorization: `Bearer ${process.env.AETHER_SERVICE_TOKEN}` } })
      .then(async r => { console.log(await r.text()); process.exit(r.ok ? 0 : 1); })' "$@"
}
# Only an account can create a project, and this trial has none: use the storage code of the app.
project="$(kubectl -n "$NS" exec deployment/aether-server -- node --input-type=module -e '
  const { getStorageService } = await import("/app/src/services/StorageService.js");
  console.log(getStorageService().getOrCreateProject("trial", "/data/repos/trial", "service"));')"
inside PUT "/api/mcp/$project/slack" '{"config":{"webhook_url":"https://example.invalid/kept"}}'
kubectl -n "$NS" rollout restart deployment/aether-server
kubectl -n "$NS" rollout status deployment/aether-server --timeout=180s
inside GET "/api/mcp/$project" | tee "$WORK/kept" | cut -c1-300
python3 -c 'import json, sys; sys.exit(not any(i.get("type") == "slack" and i.get("enabled") for i in json.load(open(sys.argv[1]))["integrations"]))' "$WORK/kept" \
  || fail "the settings were lost"

echo "==> No app restarted by itself"
kubectl -n "$NS" get pods -o jsonpath='{range .items[*]}{.metadata.name} {.status.containerStatuses[0].restartCount}{"\n"}{end}' | tee "$WORK/restarts"
! grep -qvE ' 0$' "$WORK/restarts" || fail "an app restarted"
kubectl top pods -n "$NS" 2>/dev/null || true
echo "OK: Aether runs on the platform"
