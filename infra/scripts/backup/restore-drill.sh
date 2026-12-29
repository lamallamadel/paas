#!/usr/bin/env bash
# Proves that a backup can be restored: a database in a temporary PostgreSQL on this machine,
# the files of an app by checking the archive and its SQLite databases.
# To run every month: a backup that nobody restored is not a backup.
set -euo pipefail

usage() { echo "usage: restore-drill.sh platform|project-<name>[.<app>] --key <private-key-file> [--file <local file>]" >&2; exit 2; }

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/backup/common.sh

NAME="${1:-}" KEY="" FILE=""
[[ "$NAME" == platform || "$NAME" =~ ^project-[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)?$ ]] || usage
shift
while [[ $# -gt 0 ]]; do
  case "$1" in
    --key) KEY="${2:?}"; shift 2 ;;
    --file) FILE="${2:?}"; shift 2 ;;
    *) usage ;;
  esac
done
[[ -f "$KEY" ]] || usage

WORK="$(mktemp -d)"
RUN="paas-restore-drill-$$"
trap 'rm -rf "$WORK"; docker rm -fv "$RUN" >/dev/null 2>&1 || true; docker network rm "$RUN" >/dev/null 2>&1 || true' EXIT
if [[ -z "$FILE" ]]; then
  FILE="$WORK/backup.tar.age"
  fetch_backup "$NAME" "" "$FILE"
fi

if [[ "$NAME" == *.* ]]; then
  decrypt "$KEY" "$FILE" | docker run --rm -i "$BACKUP_IMAGE" paas-restore-files --check
  echo "OK: the backup can be restored"
  exit
fi

docker network create "$RUN" >/dev/null
docker run -d --name "$RUN" --network "$RUN" -e POSTGRES_USER=drill -e POSTGRES_PASSWORD=drill postgres:16-alpine >/dev/null
for _ in $(seq 60); do
  docker exec "$RUN" pg_isready -q -h "$RUN" && break
  sleep 1
done
decrypt "$KEY" "$FILE" | docker run --rm -i --network "$RUN" -e PGHOST="$RUN" -e POSTGRES_USER=drill \
  -e POSTGRES_PASSWORD=drill "$BACKUP_IMAGE" paas-restore

query() { docker exec "$RUN" psql -XAtq -v ON_ERROR_STOP=1 -U drill "$@"; }
total=0
while read -r database; do
  query -d "$database" -c ANALYZE
  tables="$(query -d "$database" -c "SELECT count(*) FROM pg_stat_user_tables")"
  rows="$(query -d "$database" -c "SELECT coalesce(sum(n_live_tup), 0) FROM pg_stat_user_tables")"
  echo "$database: $tables tables, about $rows rows"
  total=$((total + tables))
done < <(query -d template1 -c "SELECT datname FROM pg_database WHERE datallowconn AND NOT datistemplate ORDER BY 1")
(( total > 0 )) || { echo "ERROR: the backup holds no table" >&2; exit 1; }
echo "OK: the backup can be restored"
