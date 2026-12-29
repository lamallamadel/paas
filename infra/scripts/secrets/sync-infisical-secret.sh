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

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/deploy/environment.sh
require_environment "$KUBECONFIG"

if [[ "$NAMESPACE" == "platform-shared" && ( "$SECRET_NAME" == "auth-secret" || "$SECRET_NAME" == "postgres-secret" ) ]]; then
  infra/scripts/secrets/validate-catalog-invariants.sh
fi

args=()
for mapping in "$@"; do
  if [[ "$mapping" != ?*=?* ]]; then
    echo "Invalid mapping: $mapping" >&2
    exit 1
  fi
  value="$(read_secret "${mapping#*=}")"
  args+=("--from-literal=${mapping%%=*}=$value")
done

kubectl -n "$NAMESPACE" create secret generic "$SECRET_NAME" "${args[@]}" --dry-run=client -o yaml | kubectl apply -f -
