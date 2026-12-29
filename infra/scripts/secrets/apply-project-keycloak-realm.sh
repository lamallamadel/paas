#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 3 ]]; then
  echo "usage: $0 <project.yaml> [catalog.dev.yaml] [kubeconfig-path]" >&2
  exit 2
fi

PROJECT_YAML="$1"
CATALOG="${2:-infra/secrets/catalog.dev.yaml}"
KUBECONFIG_PATH="${3:-${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}}"

if [[ ! -f "$PROJECT_YAML" ]]; then
  echo "ERROR: project contract not found: $PROJECT_YAML" >&2
  exit 1
fi

if [[ ! -f "$CATALOG" ]]; then
  echo "ERROR: catalog not found: $CATALOG" >&2
  exit 1
fi

if [[ -n "$KUBECONFIG_PATH" && ! -f "$KUBECONFIG_PATH" ]]; then
  echo "ERROR: kubeconfig not found: $KUBECONFIG_PATH" >&2
  exit 1
fi

ROOT_DIR="${PAAS_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)}"
cd "$ROOT_DIR"

PROJECT_NAME="$(python3 - <<'PY' "$PROJECT_YAML"
from pathlib import Path
import yaml, sys
doc = yaml.safe_load(Path(sys.argv[1]).read_text()) or {}
print(doc["name"])
PY
)"

TMP_BUNDLE="$(mktemp -d)"
trap 'rm -rf "$TMP_BUNDLE"' EXIT

bash infra/scripts/secrets/bootstrap-project-keycloak-dev-secrets.sh "$PROJECT_YAML" "$CATALOG"
bash infra/scripts/secrets/sync-all-from-catalog.sh "$CATALOG"

python3 infra/scripts/platform/render-project-bundle.py "$PROJECT_YAML" "$TMP_BUNDLE" >/tmp/project-keycloak-render.log
cat /tmp/project-keycloak-render.log

CONFIGMAP_YAML="$TMP_BUNDLE/_platform_shared_keycloak/keycloak-realm-configmap-${PROJECT_NAME}.yaml"
JOB_YAML="$TMP_BUNDLE/_platform_shared_keycloak/keycloak-realm-job-${PROJECT_NAME}.yaml"

[[ -f "$CONFIGMAP_YAML" ]] || { echo "ERROR: missing rendered configmap: $CONFIGMAP_YAML" >&2; exit 1; }
[[ -f "$JOB_YAML" ]] || { echo "ERROR: missing rendered job: $JOB_YAML" >&2; exit 1; }

KCTL=(kubectl)
if [[ -n "$KUBECONFIG_PATH" ]]; then
  KCTL+=(--kubeconfig "$KUBECONFIG_PATH")
fi

REALM_NAME="$("${KCTL[@]}" apply -f "$CONFIGMAP_YAML" >/tmp/project-keycloak-configmap-apply.log 2>&1; cat /tmp/project-keycloak-configmap-apply.log >/dev/null; python3 - <<'PY' "$PROJECT_YAML"
from pathlib import Path
import yaml, sys
doc = yaml.safe_load(Path(sys.argv[1]).read_text()) or {}
kc = ((doc.get("services") or {}).get("keycloak") or {})
realm = (kc.get("realm") or {}).get("name", doc["name"])
print(realm)
PY
)"

"${KCTL[@]}" -n platform-shared delete job "provision-realm-${REALM_NAME}" --ignore-not-found
"${KCTL[@]}" apply -f "$JOB_YAML"
"${KCTL[@]}" -n platform-shared wait --for=condition=complete "job/provision-realm-${REALM_NAME}" --timeout=180s
"${KCTL[@]}" -n platform-shared logs "job/provision-realm-${REALM_NAME}"

PF_LOG="$(mktemp)"
"${KCTL[@]}" -n platform-shared port-forward svc/auth 18080:8080 >"$PF_LOG" 2>&1 &
PF_PID=$!
trap 'kill "$PF_PID" >/dev/null 2>&1 || true; rm -rf "$TMP_BUNDLE"; rm -f "$PF_LOG"; rm -f /tmp/project-keycloak-openid.json' EXIT

READY=0
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:18080/realms/${REALM_NAME}/.well-known/openid-configuration" >/tmp/project-keycloak-openid.json 2>/dev/null; then
    READY=1
    break
  fi
  sleep 1
done

cat "$PF_LOG" || true

if [[ "$READY" -ne 1 ]]; then
  echo "ERROR: auth port-forward did not become ready" >&2
  exit 1
fi

head -c 1200 /tmp/project-keycloak-openid.json
echo
kill "$PF_PID" >/dev/null 2>&1 || true
