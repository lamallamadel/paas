#!/usr/bin/env bash
set -euo pipefail

FILE=$1
NS="platform-shared"
SECRET="postgres-secret"

DB=$(kubectl get secret -n $NS $SECRET -o jsonpath='{.data.POSTGRES_DB}' | base64 -d)
USER=$(kubectl get secret -n $NS $SECRET -o jsonpath='{.data.POSTGRES_USER}' | base64 -d)
PASS=$(kubectl get secret -n $NS $SECRET -o jsonpath='{.data.POSTGRES_PASSWORD}' | base64 -d)

kubectl exec -i -n $NS deploy/postgres -- \
  env PGPASSWORD=$PASS psql -U $USER $DB < $FILE

echo "Restore completed"
