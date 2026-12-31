#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

failures=0

fail() {
  echo "ERROR: $*" >&2
  failures=$((failures + 1))
}

section() {
  printf '\n=== %s ===\n' "$1"
}

section "ADR-0013 boundary check"

ADR="docs/adr/ADR-0013-control-plane-refoundation-and-legacy-cli-containment.md"
if [[ ! -f "$ADR" ]]; then
  fail "missing $ADR"
else
  echo "OK ADR present: $ADR"
fi

section "Runtime paas asset drift"

for f in paas.sh build.sh build_git.py paas_json.py; do
  src="infra/scripts/paas/$f"
  runtime="infra/k3s/projects/platform-dashboard/runtime/scripts/paas/$f"

  if [[ ! -f "$src" ]]; then
    fail "missing canonical source: $src"
    continue
  fi

  if [[ ! -f "$runtime" ]]; then
    fail "missing runtime generated asset: $runtime"
    continue
  fi

  if ! diff -u "$src" "$runtime" >/tmp/paas-runtime-drift-"$f".diff; then
    echo "--- drift detected for $f"
    cat /tmp/paas-runtime-drift-"$f".diff
    fail "runtime asset drift: $runtime differs from $src"
  else
    echo "OK $f"
  fi
done

section "Runtime sync script exists"

SYNC_SCRIPT="infra/k3s/projects/platform-dashboard/sync-runtime-assets.sh"
if [[ ! -f "$SYNC_SCRIPT" ]]; then
  fail "$SYNC_SCRIPT missing"
elif [[ ! -x "$SYNC_SCRIPT" ]]; then
  fail "$SYNC_SCRIPT is not executable"
else
  echo "OK $SYNC_SCRIPT"
fi

section "Dashboard direct shell execution boundary"

# ADR-0013 legacy allowlist.
# New child_process usage outside this list is forbidden.
allowed_child_process_files="$(
cat <<'LIST'
dashboard/src/lib/paas-cli.ts
dashboard/src/lib/kubectl.ts
dashboard/src/lib/contract-validator.ts
dashboard/src/lib/__tests__/paas-cli.test.ts
LIST
)"

while IFS= read -r hit; do
  file="${hit%%:*}"
  if ! grep -Fxq "$file" <<<"$allowed_child_process_files"; then
    fail "unauthorized child_process usage in $file"
  else
    echo "OK legacy child_process allowlisted: $file"
  fi
done < <(
  grep -RIlE 'from "child_process"|from '\''child_process'\''|require\(["'\'']child_process["'\'']\)' \
    dashboard/src \
    --exclude-dir=node_modules \
    --exclude-dir=.next \
    2>/dev/null | sort | sed 's/$/:/'
)

section "Dashboard API direct kubectl boundary"

# API routes must go through the control-plane; direct kubectl helpers are forbidden here.
if grep -RInE 'kubectlJson|@/lib/kubectl' \
  dashboard/src/app/api \
  --exclude-dir=node_modules \
  --exclude-dir=.next \
  2>/dev/null; then
  fail "direct kubectl adapter usage found in API route"
else
  echo "OK no direct kubectl adapter usage in API routes"
fi

if grep -RInE 'spawnSync\("kubectl"|spawn\("kubectl"|execFile\("kubectl"|exec\("kubectl' \
  dashboard/src/app/api \
  --exclude-dir=node_modules \
  --exclude-dir=.next \
  2>/dev/null; then
  fail "direct kubectl process execution found in API route"
else
  echo "OK no direct kubectl process execution in API routes"
fi

section "Dashboard API legacy paas-cli boundary"

if grep -RInF '@/lib/paas-cli' \
  dashboard/src/app/api \
  --exclude-dir=node_modules \
  --exclude-dir=.next \
  2>/dev/null; then
  fail "legacy paas-cli import found in Dashboard API route"
else
  echo "OK no legacy paas-cli import in Dashboard API routes"
fi

section "Dashboard API mutating legacy fallback boundary"

# Dashboard API routes must fail closed when the control-plane is unavailable.
# Legacy source markers and direct mutating shell fallbacks are forbidden here.
if grep -RInE 'controlPlaneBuild \?\?|controlPlaneDeploy \?\?|createApp\(args\)|createApp\(createArgs\)|buildApp\(name\)|buildApp\(appName\)|deployApp\(name\)|deployApp\(appName\)|restartApp\(name\)|refreshApp\(name\)|deleteApp\(name|deployProject\(name\)|deleteProject\(name|createProject\(name|addService\(projectName|removeService\(projectName|attachService\(projectName|detachService\(projectName|legacyUpdateProjectContract|source: "legacy"' \
  dashboard/src/app/api \
  --exclude-dir=node_modules \
  --exclude-dir=.next \
  2>/dev/null; then
  fail "mutating legacy fallback found in Dashboard API route"
else
  echo "OK no mutating legacy fallback in Dashboard API routes"
fi


section "Dashboard web control-plane-only runtime boundary"

if grep -RInE 'from "fs"|from '\''fs'\''|from "path"|from '\''path'\''|js-yaml|runtime-config|repoRoot|contractsDir|contract-validator|appendFileSync|mkdirSync|PAAS_SCRIPT_PATH|paas_json' \
  dashboard/src \
  --exclude-dir=node_modules \
  --exclude-dir=.next \
  --exclude='*.tsbuildinfo' \
  2>/dev/null; then
  fail "dashboard web source contains forbidden local runtime dependency"
else
  echo "OK dashboard web source has no local repo/runtime dependencies"
fi

for removed in \
  dashboard/src/lib/contracts.ts \
  dashboard/src/lib/runtime-config.ts \
  dashboard/src/lib/audit-log.ts \
  dashboard/src/lib/keycloak-theme-preview.ts
do
  if [[ -e "$removed" ]]; then
    fail "removed dashboard local-runtime file is back: $removed"
  else
    echo "OK removed file absent: $removed"
  fi
done

section "Dashboard web pod runtime isolation"

if grep -RInE '/platform|runtime-|platform-repo|operations-store|prepare-platform-runtime|PAAS_REPO_ROOT|PAAS_SCRIPT_PATH|PAAS_CONTRACTS_DIR|PAAS_KUBECONFIG_PATH|PAAS_AUDIT_DIR|PAAS_OPERATIONS_DIR' \
  infra/k3s/projects/platform-dashboard/deployment.yaml \
  infra/k3s/projects/platform-dashboard/configmap.yaml \
  2>/dev/null; then
  fail "dashboard web deployment/configmap is coupled to platform runtime"
else
  echo "OK dashboard web deployment/configmap is runtime-isolated"
fi

if ! grep -q 'name: paas-dashboard-config' infra/k3s/projects/platform-dashboard/deployment.yaml; then
  fail "dashboard web deployment does not reference paas-dashboard-config"
else
  echo "OK dashboard web uses paas-dashboard-config"
fi

if grep -q 'name: paas-control-plane-config' infra/k3s/projects/platform-dashboard/deployment.yaml; then
  fail "dashboard web deployment must not consume paas-control-plane-config"
else
  echo "OK dashboard web does not consume paas-control-plane-config"
fi


section "Platform-dashboard ServiceAccount split"

for required_sa in paas-dashboard-web paas-control-plane paas-control-plane-worker; do
  if ! grep -q "name: ${required_sa}" infra/k3s/projects/platform-dashboard/serviceaccount.yaml; then
    fail "missing ServiceAccount: ${required_sa}"
  else
    echo "OK ServiceAccount present: ${required_sa}"
  fi
done

if ! grep -q 'serviceAccountName: paas-dashboard-web' infra/k3s/projects/platform-dashboard/deployment.yaml; then
  fail "dashboard web deployment must use paas-dashboard-web ServiceAccount"
else
  echo "OK dashboard web uses paas-dashboard-web ServiceAccount"
fi

if ! grep -q 'automountServiceAccountToken: false' infra/k3s/projects/platform-dashboard/deployment.yaml; then
  fail "dashboard web deployment must disable service account token automount"
else
  echo "OK dashboard web disables service account token automount"
fi

if python3 - <<'PY_CHECK_SUBJECTS'
from pathlib import Path
import yaml

failed = False
for file in [
    "infra/k3s/projects/platform-dashboard/clusterrolebinding.yaml",
    "infra/k3s/projects/platform-dashboard/clusterrolebinding-deployer.yaml",
]:
    doc = yaml.safe_load(Path(file).read_text())
    for subject in doc.get("subjects", []):
        if subject.get("kind") == "ServiceAccount" and subject.get("name") == "platform-dashboard":
            failed = True
raise SystemExit(0 if failed else 1)
PY_CHECK_SUBJECTS
then
  fail "RBAC bindings must not target legacy platform-dashboard ServiceAccount"
else
  echo "OK RBAC bindings do not target legacy platform-dashboard ServiceAccount"
fi

if grep -q 'paas-dashboard-web' infra/k3s/projects/platform-dashboard/clusterrolebinding.yaml \
  || grep -q 'paas-dashboard-web' infra/k3s/projects/platform-dashboard/clusterrolebinding-deployer.yaml; then
  fail "dashboard web ServiceAccount must not be bound to Kubernetes reader/deployer RBAC"
else
  echo "OK dashboard web ServiceAccount has no reader/deployer ClusterRoleBinding"
fi

for bound_sa in paas-control-plane paas-control-plane-worker; do
  if ! grep -q "name: ${bound_sa}" infra/k3s/projects/platform-dashboard/clusterrolebinding.yaml; then
    fail "reader ClusterRoleBinding missing bound ServiceAccount: ${bound_sa}"
  else
    echo "OK reader ClusterRoleBinding binds ${bound_sa}"
  fi
done

if grep -q "name: paas-control-plane$" infra/k3s/projects/platform-dashboard/clusterrolebinding-deployer.yaml; then
  fail "deployer ClusterRoleBinding must not bind paas-control-plane"
else
  echo "OK deployer ClusterRoleBinding does not bind paas-control-plane"
fi

if ! grep -q "name: paas-control-plane-worker" infra/k3s/projects/platform-dashboard/clusterrolebinding-deployer.yaml; then
  fail "deployer ClusterRoleBinding missing paas-control-plane-worker"
else
  echo "OK deployer ClusterRoleBinding binds paas-control-plane-worker"
fi

section "Operations worker deployer RBAC narrowing"

if grep -qE '^      - (secrets|replicasets)$' infra/k3s/projects/platform-dashboard/clusterrole-deployer.yaml; then
  fail "operations worker deployer RBAC must not include secrets or replicasets"
else
  echo "OK operations worker deployer RBAC excludes secrets and replicasets"
fi

for required_resource in serviceaccounts persistentvolumeclaims statefulsets; do
  if ! grep -q "      - ${required_resource}$" infra/k3s/projects/platform-dashboard/clusterrole-deployer.yaml; then
    fail "operations worker deployer RBAC missing required rendered resource: ${required_resource}"
  else
    echo "OK operations worker deployer RBAC includes ${required_resource}"
  fi
done

if ! grep -q 'serviceAccountName: paas-control-plane' infra/k3s/projects/platform-dashboard/deployment-control-plane.yaml; then
  fail "control-plane deployment must use paas-control-plane ServiceAccount"
else
  echo "OK control-plane uses paas-control-plane ServiceAccount"
fi

if ! grep -q 'serviceAccountName: paas-control-plane-worker' infra/k3s/projects/platform-dashboard/deployment-operations-worker.yaml; then
  fail "operations-worker deployment must use paas-control-plane-worker ServiceAccount"
else
  echo "OK operations-worker uses paas-control-plane-worker ServiceAccount"
fi


section "Control-plane runtime ownership"

for f in \
  infra/k3s/projects/platform-dashboard/deployment-control-plane.yaml \
  infra/k3s/projects/platform-dashboard/deployment-operations-worker.yaml
do
  if ! grep -q 'name: paas-control-plane-config' "$f"; then
    fail "$f does not reference paas-control-plane-config"
  else
    echo "OK $f uses paas-control-plane-config"
  fi

  if ! grep -q 'mountPath: /platform' "$f"; then
    fail "$f no longer mounts /platform runtime"
  else
    echo "OK $f owns /platform runtime"
  fi
done

for required in PAAS_REPO_ROOT PAAS_SCRIPT_PATH PAAS_CONTRACTS_DIR PAAS_KUBECONFIG_PATH PAAS_OPERATIONS_DIR; do
  if ! grep -q "$required" infra/k3s/projects/platform-dashboard/configmap-control-plane.yaml; then
    fail "missing $required from paas-control-plane-config"
  else
    echo "OK control-plane config includes $required"
  fi
done

section "Removed dashboard mode terminology"

if grep -RInE 'DASHBOARD_MODE|dashboardMode|isReadOnlyMode|readOnlyErrorResponse|overlays/readwrite|readwrite|mode=readwrite|overlays/operator|deployer overlay|reader base|current dashboard code expects|repo root one level' \
  dashboard/src \
  infra/k3s/projects/platform-dashboard \
  infra/k3s/projects/README.md \
  docs/dashboard \
  docs/adr \
  --exclude-dir=node_modules \
  --exclude-dir=.next \
  --exclude-dir=runtime \
  --exclude='*.tsbuildinfo' \
  2>/dev/null; then
  fail "stale dashboard mode/runtime terminology found"
else
  echo "OK stale dashboard mode/runtime terminology absent"
fi

section "Sensitive API routes identity guard coverage"

while IFS= read -r f; do
  case "$f" in
    "dashboard/src/app/api/auth/[...nextauth]/route.ts")
      echo "OK public/framework route: $f"
      continue
      ;;
    "dashboard/src/app/api/health/route.ts")
      echo "OK public health route: $f"
      continue
      ;;
    "dashboard/src/app/api/auth/federated-logout/route.ts")
      if grep -q "getToken" "$f"; then
        echo "OK legacy auth route: $f"
        continue
      fi
      ;;
    "dashboard/src/app/api/auth/cli/route.ts")
      # Read by the CLI before the login: it may only tell the public address of Keycloak.
      if ! grep -q "ViaControlPlane\|fetch(" "$f" \
        && [[ "$(grep -o 'process\.env\.[A-Z_]*' "$f" | sort -u)" == "process.env.KEYCLOAK_ISSUER" ]]; then
        echo "OK public login address: $f"
        continue
      fi
      ;;
    "dashboard/src/app/api/hooks/apps/[name]/route.ts")
      # Called by GitHub and other CIs, not by a person. It may only pass the call on to the
      # control plane, which must refuse it before anything else when the signature is wrong.
      if grep -q "forwardHookCall" "$f" && ! grep -q "ViaControlPlane" "$f" \
        && grep -q "raise _refused()" control-plane/src/paas_control_plane/app_hooks.py \
        && grep -q "hmac.compare_digest" control-plane/src/paas_control_plane/app_hooks.py; then
        echo "OK signed public route: $f"
        continue
      fi
      ;;
  esac

  if grep -q "requireIdentity" "$f"; then
    echo "OK guarded: $f"
  else
    fail "missing requireIdentity in API route: $f"
  fi
done < <(find dashboard/src/app/api -type f -name route.ts | sort)

section "Runtime generated asset warning"

if grep -RIn "DO NOT EDIT\|generated" infra/k3s/projects/platform-dashboard/runtime >/dev/null 2>&1; then
  echo "OK runtime contains generated markers"
else
  echo "WARN runtime has no generated marker; recommended but not failing yet"
fi

section "Result"

if [[ "$failures" -ne 0 ]]; then
  echo "FAILED with $failures boundary violation(s)"
  exit 1
fi

echo "OK control-plane boundaries respected"
