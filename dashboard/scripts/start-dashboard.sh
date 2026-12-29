#!/bin/sh
set -euo pipefail

export HOSTNAME=0.0.0.0
export HOST=0.0.0.0
# Longer than the 90 s for which Traefik keeps an idle connection. Node closes it after 5 s
# otherwise, and a request sent at that moment gets "Bad Gateway".
export KEEP_ALIVE_TIMEOUT="${KEEP_ALIVE_TIMEOUT:-120000}"
exec node server.js --hostname 0.0.0.0 --port "${PORT:-3000}"
