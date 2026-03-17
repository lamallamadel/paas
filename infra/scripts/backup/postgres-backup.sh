#!/usr/bin/env bash
set -euo pipefail

NS="platform-shared"
SECRET="postgres-secret"

DB=$(kubectl get secret -n $NS $SECRET -o jsonpath='{.data.POSTGRES_DB}' | base64 -d)
USER=$(kubectl get secret -n $NS $SECRET -o jsonpath='{.data.POSTGRES_USER}' | base64 -d)
PASS=$(kubectl get secret -n $NS $SECRET -o jsonpath='{.data.POSTGRES_PASSWORD}' | base64 -d)

DATE=$(date +%Y%m%d-%H%M%S)
FILE="backup-postgres-$DATE.sql"

kubectl exec -n $NS deploy/postgres -- \
  env PGPASSWORD=$PASS pg_dump -U $USER $DB > $FILE

echo "Backup created: $FILE"
