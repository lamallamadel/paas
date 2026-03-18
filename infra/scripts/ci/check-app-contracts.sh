#!/usr/bin/env bash
set -euo pipefail

echo "== validating app contracts =="

for f in infra/platform-contract/examples/*.app.yaml; do
  echo "VALIDATE $f"
  python3 infra/scripts/platform/validate-app-contract.py "$f"
done

echo
echo "== rendering bundles =="

TMP=$(mktemp -d)

for f in infra/platform-contract/examples/*.app.yaml; do
  name=$(basename "$f" .app.yaml)
  out="$TMP/$name"
  echo "RENDER $f -> $out"
  python3 infra/scripts/platform/render-app-bundle.py "$f" "$out"
done

echo
echo "== verifying generated YAML =="

for f in "$TMP"/*/*.yaml; do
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
