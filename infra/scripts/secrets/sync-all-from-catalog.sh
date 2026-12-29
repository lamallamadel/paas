#!/usr/bin/env bash
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/../../.."

source infra/scripts/deploy/environment.sh
require_environment "$KUBECONFIG"

EXPECTED_CATALOG="$(environment_value secretsCatalog)"
CATALOG="${1:-$EXPECTED_CATALOG}"
if [[ ! "$CATALOG" -ef "$EXPECTED_CATALOG" ]]; then
  echo "ERROR: $PAAS_ENV uses $EXPECTED_CATALOG, not $CATALOG" >&2
  exit 1
fi

"$SCRIPT_DIR/validate-catalog-invariants.sh" "$CATALOG"

if [[ ! -f "$CATALOG" ]]; then
  echo "ERROR: catalog not found: $CATALOG" >&2
  exit 1
fi

python3 - <<'PY' "$CATALOG" | while IFS=$'\t' read -r namespace secret_name values_json mappings_json; do
import json
import sys
from pathlib import Path

try:
    import yaml
except ImportError:
    raise SystemExit("PyYAML is required. Install with: python3 -m pip install pyyaml")

catalog = Path(sys.argv[1])
data = yaml.safe_load(catalog.read_text()) or {}

for item in data.get("secrets", []):
    ns = item["namespace"]
    sn = item["secretName"]
    values = item.get("values", {})
    mappings = item.get("mappings", {})
    print(f"{ns}\t{sn}\t{json.dumps(values)}\t{json.dumps(mappings)}")
PY
  echo "==> syncing $namespace / $secret_name"

  args=()

  while IFS='=' read -r k v; do
    [[ -z "$k" ]] && continue
    args+=(--from-literal="${k}=${v}")
  done < <(python3 - <<'PY' "$values_json"
import json, sys
m = json.loads(sys.argv[1])
for k, v in m.items():
    print(f"{k}={v}")
PY
)

  while IFS='=' read -r k v; do
    [[ -z "$k" || -z "$v" ]] && continue
    secret_value="$(infisical secrets get "$v" --plain | tail -n 1)"
    args+=(--from-literal="${k}=${secret_value}")
  done < <(python3 - <<'PY' "$mappings_json"
import json, sys
m = json.loads(sys.argv[1])
for k, v in m.items():
    print(f"{k}={v}")
PY
)

  kubectl -n "$namespace" create secret generic "$secret_name" \
    "${args[@]}" \
    --dry-run=client -o yaml | kubectl apply -f -
done

echo "OK: catalog sync completed."
