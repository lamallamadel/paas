#!/usr/bin/env bash
set -euo pipefail

echo "== validating project contracts =="

found=0
while IFS= read -r -d '' file; do
  found=1
  echo "VALIDATE $file"
  python3 infra/scripts/platform/validate-project-contract.py "$file"
done < <(find infra/platform-contract/examples -type f -name '*.project.yaml' -print0 | sort -z)

if [[ "$found" -eq 0 ]]; then
  echo "No project contracts found."
fi

echo
echo "PROJECT CONTRACTS OK"
