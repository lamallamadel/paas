#!/usr/bin/env bash
# Proves that the saved state of K3s can be restored: in a K3s server without network and without
# any pod, on this machine. Nothing of the real cluster is touched, and nothing can be sent from here.
# With KUBECONFIG, the restored objects are also compared with the ones of the real cluster, read-only.
#
#   K3S_TOKEN=... BACKUP_S3_...=... cluster-restore-drill.sh [--file <local snapshot>]
#
# The BACKUP_S3_ variables are those of common.sh, with the bucket and the key of the snapshots.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/backup/common.sh
[[ $# -eq 0 || ( $# -eq 2 && "$1" == --file && -f "$2" ) ]] || { echo "usage: cluster-restore-drill.sh [--file <snapshot>]" >&2; exit 2; }
: "${K3S_TOKEN:?K3S_TOKEN is required: the one of the saved cluster}"

VERSION="$(sed -n 's/^K3S_VERSION=//p' infra/scripts/bootstrap/install-k3s.sh)"
IMAGE="rancher/k3s:${VERSION/+/-}" RUN="paas-cluster-drill-$$"
# The snapshot holds every secret of the cluster: private folder, always deleted.
umask 077
WORK="$(mktemp -d)"
trap 'docker rm -fv "$RUN" >/dev/null 2>&1 || true; docker volume rm "$RUN" >/dev/null 2>&1 || true
  docker network rm "$RUN" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT

if [[ $# -eq 2 ]]; then
  cp "$2" "$WORK/snapshot"
else
  name="$(store lsf --files-only "store:$BACKUP_S3_BUCKET" | grep '^etcd-snapshot-' | sort -t- -k5 -n | tail -n 1)" || true
  [[ -n "$name" ]] || { echo "ERROR: no snapshot in the bucket" >&2; exit 1; }
  echo "==> Downloading $name ($(date -u -d "@${name##*-}" '+%F %H:%M UTC'))"
  for attempt in 1 2 3; do
    store cat "store:$BACKUP_S3_BUCKET/$name" > "$WORK/snapshot" && break
    (( attempt < 3 )) || { echo "ERROR: the download was cut" >&2; exit 1; }
  done
fi

cat > "$WORK/config.yaml" <<YAML
node-name: restored
token: $K3S_TOKEN
cluster-init: true
secrets-encryption: true
disable-agent: true
YAML
docker volume create "$RUN" >/dev/null
docker network create --internal "$RUN" >/dev/null
# K3s refuses to start without a default route. This one leads nowhere: Docker blocks what leaves the network.
start='ip route add default dev eth0; if nc -z -w 3 1.1.1.1 443; then echo "level=fatal the network is open"; exit 1; fi; exec k3s server "$@"'
options=(--name "$RUN" --network "$RUN" -v "$RUN:/var/lib/rancher/k3s" -v "$WORK/config.yaml:/etc/rancher/k3s/config.yaml:ro"
  -v "$WORK/snapshot:/snapshot:ro" --cap-add NET_ADMIN --entrypoint sh "$IMAGE" -c "$start" sh)

echo "==> Restoring in $IMAGE"
started=$SECONDS
if ! timeout 180 docker run --rm "${options[@]}" --cluster-reset --cluster-reset-restore-path=/snapshot > "$WORK/reset.log" 2>&1 \
  || ! grep -q 'has been reset' "$WORK/reset.log"; then
  grep -E 'level=(fatal|error)' "$WORK/reset.log" | tail -n 5 >&2
  echo "ERROR: the snapshot was not restored" >&2; exit 1
fi
docker run -d "${options[@]}" >/dev/null
restored() { docker exec "$RUN" kubectl "$@"; }
until restored get --raw=/readyz >/dev/null 2>&1; do
  (( SECONDS - started < 240 )) || { docker logs --tail 20 "$RUN" >&2; echo "ERROR: the restored server does not answer" >&2; exit 1; }
  sleep 2
done
echo "ok the server answers after $((SECONDS - started)) s"

KINDS="namespaces,deployments,statefulsets,cronjobs,services,ingresses,networkpolicies,configmaps,persistentvolumes,persistentvolumeclaims,secrets"
restored get "$KINDS" -A -o json > "$WORK/restored.json"
if [[ -n "${KUBECONFIG:-}" ]]; then
  kubectl get "$KINDS" -A -o json > "$WORK/real.json"
fi
python3 infra/scripts/backup/compare_clusters.py "$WORK"/restored.json $([[ -z "${KUBECONFIG:-}" ]] || echo "$WORK/real.json")
echo "OK: the state of the cluster can be restored. Its volumes are restored apart (docs/data/BACKUP-POLICY.md)."
