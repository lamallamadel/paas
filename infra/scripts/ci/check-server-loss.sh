#!/usr/bin/env bash
#   check-server-loss.sh server|worker
# The control server, or a worker, disappears with its disk. With the last snapshot and the last backups, a new
# empty one takes its place: the apps and their data come back, and the other server loses nothing.
# Throwaway K3s servers in Docker, set up like the staging. The storage is outside of the cluster.
set -euo pipefail

ROLE="${1:-}"
case "$ROLE" in
  server) LOST=server-1 OTHER=worker-1 ;;
  worker) LOST=worker-1 OTHER=server-1 ;;
  *) echo "usage: $0 server|worker" >&2; exit 2 ;;
esac
cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
export BACKUP_IMAGE=ghcr.io/lamallamadel/paas-backup:dev PAAS_ENV=dev
APP_IMAGE=ghcr.io/lamallamadel/paas-control-plane:dev
VERSION="$(sed -n 's/^K3S_VERSION=//p' infra/scripts/bootstrap/install-k3s.sh)"
IMAGE="rancher/k3s:${VERSION/+/-}" RUN=paas-loss SERVER=172.29.7.10 WORKER=172.29.7.11 STORAGE=172.29.7.20
umask 077
WORK="$(mktemp -d)"
export KUBECONFIG="$WORK/kubeconfig"
finish() {
  status=$?
  if (( status )); then
    timeout 20 kubectl get nodes,pods,pvc,pv -A -o wide || true
    timeout 20 kubectl get events -A --field-selector type=Warning --sort-by=.lastTimestamp | tail -20 || true
    for role in server worker; do
      echo "== $role"
      docker logs --tail 400 "$RUN-$role" 2>&1 | grep -E 'level=(warning|error|fatal)|^E' | tail -15 | cut -c1-300 || true
    done
  fi
  docker rm -fv "$RUN-server" "$RUN-worker" "$RUN-storage" >/dev/null 2>&1 || true
  docker volume rm "$RUN-server" "$RUN-worker" >/dev/null 2>&1 || true
  docker network rm "$RUN" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap finish EXIT
# Without this, a trial stopped by its time limit would say nothing.
trap 'exit 143' TERM

docker network create --subnet 172.29.7.0/24 "$RUN" >/dev/null
docker run --rm "$BACKUP_IMAGE" age-keygen > "$WORK/key" 2>/dev/null
RECIPIENT="$(sed -n 's/^# public key: //p' "$WORK/key")"
mkdir "$WORK/server" "$WORK/worker"
TOKEN="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
cat > "$WORK/server/config.yaml" <<YAML
node-name: server-1
node-ip: $SERVER
advertise-address: $SERVER
token: $TOKEN
tls-san: [127.0.0.1]
cluster-init: true
secrets-encryption: true
disable: [traefik, metrics-server]
YAML
cat > "$WORK/worker/config.yaml" <<YAML
node-name: worker-1
node-ip: $WORKER
token: $TOKEN
server: https://$SERVER:6443
YAML

# The image has its own volume on this very folder: a disk mounted higher would stay empty.
# The password of the node stays in the container: a new server has another one, as in reality.
machine() { # server|worker, address, docker options..., -- k3s arguments
  local role="$1" address="$2"; shift 2
  local options=()
  while [[ "$1" != -- ]]; do options+=("$1"); shift; done; shift
  docker run --privileged --name "$RUN-$role" --hostname "$role-1" --network "$RUN" --ip "$address" --tmpfs /run --tmpfs /var/run \
    -v "$RUN-$role:/var/lib/rancher/k3s" -v "$WORK/$role:/etc/rancher/k3s-config:ro" "${options[@]}" \
    "$IMAGE" "$@" --config /etc/rancher/k3s-config/config.yaml
}
load_images() {
  docker save "$BACKUP_IMAGE" "$APP_IMAGE" | docker exec -i "$RUN-$1" ctr -n k8s.io images import - >/dev/null
}
wait_api() {
  for _ in $(seq 90); do
    if docker exec "$RUN-server" cat /etc/rancher/k3s/k3s.yaml 2>/dev/null | sed 's#127.0.0.1:6443#127.0.0.1:16444#' > "$KUBECONFIG" \
      && kubectl get --raw=/readyz >/dev/null 2>&1; then return; fi
    sleep 2
  done
  echo "ERROR: the server does not answer" >&2; return 1
}
ready() { for _ in $(seq 60); do ! kubectl wait --for=condition=Ready "node/$1" --timeout=5s >/dev/null 2>&1 || return 0; sleep 1; done; echo "ERROR: $1 is not ready" >&2; return 1; }

echo "==> A cluster with a server, a worker, and a storage elsewhere"
docker run -d --name "$RUN-storage" --network "$RUN" --ip "$STORAGE" --user 0 -v "$PWD/infra/scripts/ci/fake-s3.py:/fake-s3.py:ro" \
  --entrypoint python3 "$APP_IMAGE" /fake-s3.py /data 8000 >/dev/null
machine server "$SERVER" -d -p 127.0.0.1:16444:6443 -- server >/dev/null
wait_api
machine worker "$WORKER" -d -- agent >/dev/null
ready server-1; ready worker-1
load_images server & load_images worker & wait -n; wait -n
kubectl -n kube-system create configmap paas-environment --from-literal=name=dev

cat > "$WORK/drill.project.yaml" <<YAML
name: drill
services:
  postgres: {mode: dedicated}
apps:
$(for app in notes kept; do cat <<APP
  - name: $app
    image: $APP_IMAGE
    port: 8080
    healthPath: /
    service: {port: 8080}
    command: [python3, -m, http.server, "8080", --directory, /tmp]
    deploymentStrategy: {type: Recreate}
    resources: {requests: {cpu: 10m, memory: 32Mi}, limits: {cpu: 200m, memory: 128Mi}}
    pvcMounts: [{name: data, claimName: $app-data, size: 1Gi, accessModes: [ReadWriteOnce], mountPath: /data}]
APP
done)
YAML
python3 infra/scripts/platform/validate-project-contract.py "$WORK/drill.project.yaml"
python3 infra/scripts/platform/render-project-bundle.py "$WORK/drill.project.yaml" "$WORK/out" >/dev/null
# These images only exist here.
find "$WORK/out" -name '*.yaml' -exec sed -i 's/imagePullPolicy: Always/imagePullPolicy: IfNotPresent/' {} +
kubectl apply -f "$WORK/out/namespace.yaml"
python3 infra/scripts/platform/service_secrets.py "$WORK/drill.project.yaml" "$WORK/out"
NS=project-drill
kubectl -n "$NS" create secret generic paas-backup-storage --from-literal=BACKUP_S3_ENDPOINT="http://$STORAGE:8000" \
  --from-literal=BACKUP_S3_REGION=gra --from-literal=BACKUP_S3_BUCKET=backups --from-literal=BACKUP_S3_ACCESS_KEY_ID=test \
  --from-literal=BACKUP_S3_SECRET_ACCESS_KEY=test --from-literal=BACKUP_AGE_RECIPIENT="$RECIPIENT"
kubectl apply -f - <<YAML
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: test-storage, namespace: $NS}
spec:
  podSelector: {matchLabels: {app.kubernetes.io/component: backup}}
  policyTypes: [Egress]
  egress: [{to: [{ipBlock: {cidr: $STORAGE/32}}]}]
YAML

# A volume stays on the server that its app first ran on.
kubectl cordon "$OTHER"
kubectl apply -k "$WORK/out"
kubectl -n "$NS" scale deployment/kept --replicas=0
kubectl -n "$NS" rollout status statefulset/drill-postgres --timeout=180s
kubectl -n "$NS" rollout status deployment/notes --timeout=120s
# The DNS of the cluster has one instance: it is lost with the server, as it could be on the staging.
kubectl -n kube-system rollout restart deployment/coredns
kubectl -n kube-system rollout status deployment/coredns --timeout=120s
kubectl uncordon "$OTHER"; kubectl cordon "$LOST"
kubectl -n "$NS" wait --for=delete pod -l app.kubernetes.io/name=kept --timeout=90s
if [[ "$(kubectl -n "$NS" get pvc kept-data -o jsonpath='{.metadata.annotations.volume\.kubernetes\.io/selected-node}')" == "$LOST" ]]; then
  kubectl -n "$NS" delete pvc kept-data; kubectl apply -f "$WORK/out/kept/pvc-data.yaml"
fi
kubectl -n "$NS" scale deployment/kept --replicas=1
kubectl -n "$NS" rollout status deployment/kept --timeout=120s
kubectl uncordon "$LOST"
[[ "$(kubectl -n "$NS" get pods -o jsonpath='{range .items[*]}{.metadata.labels.app\.kubernetes\.io/name}={.spec.nodeName}{"\n"}{end}' | sort -u | grep -c "=$LOST$")" == 2 ]] \
  || { kubectl -n "$NS" get pods -o wide; echo "ERROR: the apps are not where this trial needs them" >&2; exit 1; }

sql() { kubectl -n "$NS" exec drill-postgres-0 -- psql -XAtq -v ON_ERROR_STOP=1 -U app -d app -c "$1"; }
sql "CREATE TABLE orders (v text); INSERT INTO orders VALUES ('precious')"
for app in notes kept; do kubectl -n "$NS" exec "deployment/$app" -- sh -c "echo $app-precious > /data/file"; done

echo "==> The backups and the snapshot of the night"
for job in drill-postgres-backup notes-files-backup; do
  kubectl -n "$NS" create job "now-$job" --from="cronjob/$job" --dry-run=client -o json \
    | python3 -c 'import json, sys; job = json.load(sys.stdin); job["metadata"].pop("ownerReferences", None); print(json.dumps(job))' | kubectl create -f -
  kubectl -n "$NS" wait --for=condition=Complete "job/now-$job" --timeout=180s || { kubectl -n "$NS" logs "job/now-$job"; exit 1; }
  path="$(kubectl -n "$NS" logs "job/now-$job" | sed -n 's/^sent \([^ ]*daily[^ ]*\) .*/\1/p')"
  docker exec "$RUN-storage" cat "/data/backups/$path" > "$WORK/$job"
  kubectl -n "$NS" delete job "now-$job"
done
docker exec "$RUN-server" k3s etcd-snapshot save --config /etc/rancher/k3s-config/config.yaml --name night >/dev/null 2>&1
docker exec "$RUN-server" sh -c 'cat /var/lib/rancher/k3s/server/db/snapshots/night*' > "$WORK/server/snapshot"
[[ -s "$WORK/server/snapshot" ]]

# The cluster remembers that a lost server was ready: only a new sign of life proves it.
sign() { timeout 10 kubectl -n kube-node-lease get lease "$1" -o jsonpath='{.spec.renewTime}' || true; }
alive() { # node, sign of life before
  for _ in $(seq 60); do
    now="$(sign "$1")"
    [[ -z "$now" || "$now" == "$2" ]] || { echo "$1 is back"; return 0; }
    sleep 2
  done
  echo "ERROR: $1 did not come back" >&2; return 1
}
kept_pod() { kubectl -n "$NS" get pod -l app.kubernetes.io/name=kept -o jsonpath='{.items[*].metadata.uid} {.items[*].status.containerStatuses[*].restartCount}'; }
kept_before="$(kept_pod)"

echo "==> $LOST and its disk are lost"
started=$SECONDS
docker rm -fv "$RUN-$ROLE" >/dev/null
docker volume rm "$RUN-$ROLE" >/dev/null

if [[ "$ROLE" == server ]]; then
  echo "==> A new server: the installer starts it empty, then the snapshot is restored"
  machine server "$SERVER" -d -p 127.0.0.1:16444:6443 -- server >/dev/null
  wait_api
  ! kubectl get namespace "$NS" >/dev/null 2>&1 || { echo "ERROR: the state was never lost, this trial proves nothing" >&2; exit 1; }
  docker stop "$RUN-server" >/dev/null; docker rm "$RUN-server" >/dev/null
  machine server "$SERVER" --rm -- server --cluster-reset --cluster-reset-restore-path=/etc/rancher/k3s-config/snapshot > "$WORK/reset.log" 2>&1 || true
  grep -q 'has been reset' "$WORK/reset.log" || { tail -n 15 "$WORK/reset.log" | cut -c1-300 >&2; exit 1; }
  machine server "$SERVER" -d -p 127.0.0.1:16444:6443 -- server >/dev/null
  wait_api
  # K3s refuses a new server with the name of an old one, until its old password is forgotten. Never delete the
  # node itself: K3s would try to remove the only member of its own database, and the deletion would never end.
  before="$(sign server-1)"
  kubectl -n kube-system delete secret server-1.node-password.k3s --timeout=60s
  alive server-1 "$before"; ready server-1
  before="$(sign worker-1)"
  # The worker still trusts the old server.
  timeout 60 docker restart "$RUN-worker" >/dev/null
  alive worker-1 "$before"; ready worker-1
else
  echo "==> A new worker: the old one is removed first, or K3s refuses another one with its name"
  before="$(sign worker-1)"
  kubectl delete node worker-1 --timeout=90s
  machine worker "$WORKER" -d -- agent >/dev/null
  alive worker-1 "$before"; ready worker-1
  kubectl -n kube-system rollout status deployment/coredns --timeout=120s
fi
load_images "$ROLE"
kept() {
  for _ in $(seq 30); do
    [[ "$(timeout 10 kubectl -n "$NS" exec deployment/kept -- cat /data/file 2>/dev/null)" != kept-precious ]] || return 0
    sleep 3
  done
  echo "ERROR: the other server lost data" >&2; return 1
}
kept
echo "the other server kept its data"

echo "==> Empty volumes, then the data"
python3 infra/scripts/backup/replace-lost-volumes.py "$LOST" --confirm "$LOST" | tee "$WORK/replaced"
! grep -q 'kept' "$WORK/replaced" || { echo "ERROR: a volume of the other server was replaced" >&2; exit 1; }
kubectl -n "$NS" rollout status statefulset/drill-postgres --timeout=180s
kubectl -n "$NS" rollout status deployment/notes --timeout=120s
[[ -z "$(sql "SELECT to_regclass('orders')")" ]] || { echo "ERROR: the data was never lost, this trial proves nothing" >&2; exit 1; }
bash infra/scripts/backup/restore.sh drill --key "$WORK/key" --file "$WORK/drill-postgres-backup"
bash infra/scripts/backup/restore.sh drill --app notes --key "$WORK/key" --file "$WORK/notes-files-backup"
kubectl -n "$NS" rollout status deployment/notes --timeout=120s
[[ "$(sql 'SELECT v FROM orders')" == precious ]] || { echo "ERROR: the database was not restored" >&2; exit 1; }
[[ "$(kubectl -n "$NS" exec deployment/notes -- cat /data/file)" == notes-precious ]] || { echo "ERROR: the files were not restored" >&2; exit 1; }
kept
# A lost worker must not even restart the apps of the others.
[[ "$ROLE" == server || "$(kept_pod)" == "$kept_before" ]] || { echo "ERROR: an app of the other server was restarted" >&2; exit 1; }
echo "OK: state and data are back $((SECONDS - started)) s after the loss of $LOST and its disk"
