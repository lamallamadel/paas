#!/usr/bin/env bash
set -euo pipefail

CATALOG="${1:-infra/secrets/catalog.dev.yaml}"

if [[ ! -f "$CATALOG" ]]; then
  echo "ERROR: catalog not found: $CATALOG" >&2
  exit 1
fi

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "ERROR: missing command: $1" >&2
    exit 1
  }
}

need_cmd python3
need_cmd infisical

MAPS_JSON="$(
python3 - <<'PY' "$CATALOG"
import json
import sys
from pathlib import Path

try:
    import yaml
except ImportError:
    raise SystemExit("PyYAML is required. Install with: python3 -m pip install pyyaml")

catalog = Path(sys.argv[1])
data = yaml.safe_load(catalog.read_text()) or {}

by_secret = {}
for item in data.get("secrets", []):
    by_secret[(item["namespace"], item["secretName"])] = item.get("mappings", {})

required = [
    ("platform-shared", "postgres-secret"),
    ("platform-shared", "auth-secret"),
]

for key in required:
    if key not in by_secret:
        raise SystemExit(f"ERROR: missing secret mapping in catalog: {key[0]}/{key[1]}")

print(json.dumps({
    "postgres": by_secret[("platform-shared", "postgres-secret")],
    "auth": by_secret[("platform-shared", "auth-secret")]
}))
PY
)"

pg_user_key="$(python3 - <<'PY' "$MAPS_JSON"
import json, sys
m = json.loads(sys.argv[1])
print(m["postgres"]["POSTGRES_USER"])
PY
)"

pg_pass_key="$(python3 - <<'PY' "$MAPS_JSON"
import json, sys
m = json.loads(sys.argv[1])
print(m["postgres"]["POSTGRES_PASSWORD"])
PY
)"

kc_user_key="$(python3 - <<'PY' "$MAPS_JSON"
import json, sys
m = json.loads(sys.argv[1])
print(m["auth"]["KC_DB_USERNAME"])
PY
)"

kc_pass_key="$(python3 - <<'PY' "$MAPS_JSON"
import json, sys
m = json.loads(sys.argv[1])
print(m["auth"]["KC_DB_PASSWORD"])
PY
)"

echo "==> validating platform-shared invariants"

pg_user="$(infisical secrets get "$pg_user_key" --plain | tail -n 1)"
pg_pass="$(infisical secrets get "$pg_pass_key" --plain | tail -n 1)"
kc_user="$(infisical secrets get "$kc_user_key" --plain | tail -n 1)"
kc_pass="$(infisical secrets get "$kc_pass_key" --plain | tail -n 1)"

fail=0

if [[ "$pg_user" != "$kc_user" ]]; then
  echo "ERROR: username invariant failed: postgres($pg_user_key) != auth($kc_user_key)" >&2
  fail=1
fi

if [[ "$pg_pass" != "$kc_pass" ]]; then
  echo "ERROR: password invariant failed: postgres($pg_pass_key) != auth($kc_pass_key)" >&2
  fail=1
fi

if [[ "$fail" -ne 0 ]]; then
  exit 1
fi

echo "OK: platform-shared auth/postgres invariants valid"

python3 - <<PY2 "$CATALOG"
import sys
from pathlib import Path
try:
    import yaml
except ImportError:
    raise SystemExit("PyYAML is required. Install with: python3 -m pip install pyyaml")

catalog = Path(sys.argv[1])
data = yaml.safe_load(catalog.read_text()) or {}
for item in data.get("secrets", []):
    name = item.get("secretName", "")
    values = item.get("values", {}) or {}
    if name.endswith("-keycloak-credentials"):
        for k in values:
            if not k.endswith("_CLIENT_SECRET"):
                raise SystemExit(f"ERROR: invalid keycloak secret key in {name}: {k}")
print("OK: project keycloak catalog entries valid")
PY2
