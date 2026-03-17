#!/usr/bin/env bash
set -euo pipefail

DATE=$(date +%Y%m%d-%H%M%S)
DIR="backup-minio-$DATE"

mkdir -p $DIR

kubectl port-forward -n platform-shared svc/minio 9000:9000 &

sleep 5

mc alias set local http://localhost:9000 $MINIO_ROOT_USER $MINIO_ROOT_PASSWORD

mc mirror local $DIR

echo "MinIO backup stored in $DIR"
