#!/usr/bin/env bash
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"

if [[ $# -lt 3 ]]; then
  echo "Usage: $0 <namespace> <k8s-secret-name> <KEY=INFISICAL_SECRET_NAME> [KEY=INFISICAL_SECRET_NAME ...]" >&2
  exit 1
fi

NAMESPACE="$1"
SECRET_NAME="$2"
shift 2

if [[ "$NAMESPACE" == "platform-shared" && ( "$SECRET_NAME" == "auth-secret" || "$SECRET_NAME" == "postgres-secret" ) ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  "$SCRIPT_DIR/validate-catalog-invariants.sh"
fi

TMP_ENV="$(mktemp)"
trap 'rm -f "$TMP_ENV"' EXIT

for mapping in "$@"; do
  K8S_KEY="${mapping%%=*}"
  INFISICAL_KEY="${mapping#*=}"

  if [[ -z "$K8S_KEY" || -z "$INFISICAL_KEY" || "$K8S_KEY" == "$INFISICAL_KEY" && "$mapping" != *=* ]]; then
    echo "Invalid mapping: $mapping" >&2
    exit 1
  fi

  VALUE="$(infisical secrets get "$INFISICAL_KEY" --plain | tail -n 1)"
  printf '%s=%s\n' "$K8S_KEY" "$VALUE" >> "$TMP_ENV"
done

kubectl -n "$NAMESPACE" create secret generic "$SECRET_NAME" \
  $(while IFS='=' read -r k v; do printf -- "--from-literal=%s=%q " "$k" "$v"; done < "$TMP_ENV") \
  --dry-run=client -o yaml | kubectl apply -f -
