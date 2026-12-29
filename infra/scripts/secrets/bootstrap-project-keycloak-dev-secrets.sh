#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "usage: $0 <project.yaml> [catalog.dev.yaml]" >&2
  exit 2
fi

PROJECT_YAML="$1"
CATALOG="${2:-infra/secrets/catalog.dev.yaml}"

if [[ ! -f "$PROJECT_YAML" ]]; then
  echo "ERROR: project contract not found: $PROJECT_YAML" >&2
  exit 1
fi

if [[ ! -f "$CATALOG" ]]; then
  echo "ERROR: catalog not found: $CATALOG" >&2
  exit 1
fi

TMP_FRAGMENT="$(mktemp)"
python3 infra/scripts/secrets/render-project-keycloak-secret-catalog.py "$PROJECT_YAML" > "$TMP_FRAGMENT"

python3 - <<'PY' "$CATALOG" "$TMP_FRAGMENT"
import sys
from pathlib import Path
try:
    import yaml
except ImportError:
    raise SystemExit("PyYAML is required. Install with: python3 -m pip install pyyaml")

catalog_path = Path(sys.argv[1])
fragment_path = Path(sys.argv[2])

catalog = yaml.safe_load(catalog_path.read_text()) or {}
fragment = yaml.safe_load(fragment_path.read_text()) or {}

catalog_items = catalog.get("secrets", []) or []
fragment_items = fragment.get("secrets", []) or []

index = {
    (item.get("namespace"), item.get("secretName")): i
    for i, item in enumerate(catalog_items)
}

for item in fragment_items:
    key = (item.get("namespace"), item.get("secretName"))
    if key in index:
        catalog_items[index[key]] = item
    else:
        catalog_items.append(item)

catalog["secrets"] = catalog_items
catalog_path.write_text(yaml.safe_dump(catalog, sort_keys=False, default_flow_style=False))
print(f"UPDATED {catalog_path}")
for item in fragment_items:
    print(f"- {item.get('namespace')}/{item.get('secretName')}")
PY

rm -f "$TMP_FRAGMENT"

PAAS_ENV=dev bash infra/scripts/secrets/validate-catalog-invariants.sh "$CATALOG"
echo "OK: project keycloak dev secrets bootstrapped into $CATALOG"
