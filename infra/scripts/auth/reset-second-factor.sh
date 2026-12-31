#!/usr/bin/env bash
# Forget the second factor of an account of the platform, when its phone is lost.
# An administrator sets up a new one at the next login. The open sessions are closed.
set -euo pipefail

[[ $# -eq 1 && "$1" =~ ^[a-z0-9._@-]+$ ]] || { echo "Usage: PAAS_ENV=<dev|staging> $0 <username>" >&2; exit 1; }
: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
username="$1"

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/deploy/environment.sh
require_environment "$KUBECONFIG"

kubectl -n platform-shared exec -i deploy/auth -- bash -s -- "$username" <<'POD'
set -euo pipefail
export HOME=/tmp
config="$(mktemp)"
trap 'rm -f "$config"' EXIT
kc() { local action="$1"; shift; /opt/keycloak/bin/kcadm.sh "$action" "$@" --config "$config"; }
kc config credentials --server http://127.0.0.1:8080 --realm master --user "$KEYCLOAK_ADMIN" --password "$KEYCLOAK_ADMIN_PASSWORD" 2>/dev/null
id="$(kc get users -r paas -q "username=$1" -q exact=true --fields id --format csv --noquotes)"
[[ -n "$id" ]] || { echo "ERROR: no account $1" >&2; exit 1; }
removed=0
while IFS=, read -r credential type; do
  [[ "$type" == otp ]] || continue
  kc delete "users/$id/credentials/$credential" -r paas
  removed=$((removed + 1))
done < <(kc get "users/$id/credentials" -r paas --fields id,type --format csv --noquotes)
kc create "users/$id/logout" -r paas -b '{}'
echo "OK: $removed second factor(s) removed from $1."
POD
