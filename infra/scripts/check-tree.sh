#!/usr/bin/env bash
set -euo pipefail

echo "== docs =="
find docs -maxdepth 2 -type f | sort || true
echo
echo "== infra =="
find infra -maxdepth 5 -type f | sort || true
