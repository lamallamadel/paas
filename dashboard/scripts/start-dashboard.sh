#!/usr/bin/env bash
set -euo pipefail

export HOSTNAME=0.0.0.0
export HOST=0.0.0.0
exec node server.js --hostname 0.0.0.0 --port "${PORT:-3000}"
