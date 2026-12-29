#!/usr/bin/env bash
# Shared by restore.sh and restore-drill.sh. Reads backups with a key of the operator:
# the one of the cluster can only write.
BACKUP_IMAGE="${BACKUP_IMAGE:-ghcr.io/lamallamadel/paas-backup:dev}"

store() {
  for name in BACKUP_S3_ENDPOINT BACKUP_S3_REGION BACKUP_S3_BUCKET BACKUP_READ_ACCESS_KEY_ID BACKUP_READ_SECRET_ACCESS_KEY; do
    [[ -n "${!name:-}" ]] || { echo "ERROR: $name is required to read the storage. Or use --file." >&2; return 1; }
  done
  RCLONE_CONFIG_STORE_ENDPOINT="$BACKUP_S3_ENDPOINT" RCLONE_CONFIG_STORE_REGION="$BACKUP_S3_REGION" \
  RCLONE_CONFIG_STORE_ACCESS_KEY_ID="$BACKUP_READ_ACCESS_KEY_ID" \
  RCLONE_CONFIG_STORE_SECRET_ACCESS_KEY="$BACKUP_READ_SECRET_ACCESS_KEY" \
    docker run --rm -e RCLONE_CONFIG=/dev/null -e RCLONE_CONFIG_STORE_TYPE=s3 -e RCLONE_CONFIG_STORE_PROVIDER=Other \
      -e RCLONE_CONFIG_STORE_ENDPOINT -e RCLONE_CONFIG_STORE_REGION -e RCLONE_CONFIG_STORE_ACCESS_KEY_ID \
      -e RCLONE_CONFIG_STORE_SECRET_ACCESS_KEY "$BACKUP_IMAGE" rclone "$@"
}

list_backups() {
  store lsf --recursive --files-only --include "/daily/$1/**" --include "/weekly/$1/**" "store:$BACKUP_S3_BUCKET" | sort
}

# Downloads the backup $2 of $1, or the last one, in the file $3.
fetch_backup() {
  local backup="$2"
  if [[ -z "$backup" ]]; then
    backup="$(list_backups "$1" | grep '^daily/' | tail -n 1)" || true
    [[ -n "$backup" ]] || { echo "ERROR: no backup of $1" >&2; return 1; }
  fi
  echo "==> Downloading $backup" >&2
  store cat "store:$BACKUP_S3_BUCKET/$backup" > "$3"
}

# The private key stays on this machine, and the decrypted data is never written on its disk.
decrypt() {
  docker run --rm -i --user "$(id -u):$(id -g)" -v "$(realpath "$1"):/key:ro" "$BACKUP_IMAGE" age --decrypt -i /key < "$2"
}
