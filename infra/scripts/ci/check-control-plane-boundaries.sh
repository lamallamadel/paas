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

for f in paas.sh build.sh paas_json.py; do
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

# Mutating Dashboard API routes must fail closed when the control-plane is unavailable.
# Read-only legacy fallbacks are still tolerated during the next convergence tranche.
if grep -RInE 'controlPlaneBuild \?\?|controlPlaneDeploy \?\?|createApp\(args\)|createApp\(createArgs\)|buildApp\(name\)|buildApp\(appName\)|deployApp\(name\)|deployApp\(appName\)|restartApp\(name\)|refreshApp\(name\)|deleteApp\(name|deployProject\(name\)|deleteProject\(name|createProject\(name|addService\(projectName|removeService\(projectName|attachService\(projectName|detachService\(projectName|legacyUpdateProjectContract|source: "legacy"' \
  dashboard/src/app/api \
  --exclude-dir=node_modules \
  --exclude-dir=.next \
  2>/dev/null; then
  fail "mutating legacy fallback found in Dashboard API route"
else
  echo "OK no mutating legacy fallback in Dashboard API routes"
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
