#!/usr/bin/env bash
set -euo pipefail
shopt -s nullglob

echo "== validating app contracts =="

mapfile -t contracts < <(printf '%s\n' infra/platform-contract/examples/*.app.yaml | LC_ALL=C sort)
if ((${#contracts[@]} == 0)); then
  echo "ERROR: no app contracts found in infra/platform-contract/examples" >&2
  exit 1
fi

for f in "${contracts[@]}"; do
  echo "VALIDATE $f"
  python3 infra/scripts/platform/validate-app-contract.py "$f"
done

echo
echo "== rendering bundles =="

TMP=$(mktemp -d)

for f in "${contracts[@]}"; do
  name=$(basename "$f" .app.yaml)
  out="$TMP/$name"
  echo "RENDER $f -> $out"
  python3 infra/scripts/platform/render-app-bundle.py "$f" "$out"
done

echo
echo "== verifying generated YAML =="

mapfile -t rendered_yaml < <(printf '%s\n' "$TMP"/*/*.yaml | LC_ALL=C sort)
if ((${#rendered_yaml[@]} == 0)); then
  echo "ERROR: no rendered YAML files generated from app contracts" >&2
  exit 1
fi

for f in "${rendered_yaml[@]}"; do
  echo "CHECK $f"
  python3 - "$f" <<'PY'
import sys, yaml
with open(sys.argv[1]) as fh:
    list(yaml.safe_load_all(fh))
print("OK")
PY
done

echo
echo "APP CONTRACTS OK"
