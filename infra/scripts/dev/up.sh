#!/usr/bin/env bash
# Start the local dev cluster and deploy the platform in it, without observability.
# Can be run again: existing secrets and data are kept.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT_DIR"

CLUSTER="paas-dev"
export KUBECONFIG="$ROOT_DIR/.kube/${CLUSTER}.yaml" PAAS_ENV=dev

for tool in docker k3d kubectl python3; do
  command -v "$tool" >/dev/null || { echo "ERROR: $tool is required" >&2; exit 1; }
done

if ! k3d cluster list "$CLUSTER" >/dev/null 2>&1; then
  available="$(awk '/MemAvailable/ {print int($2 / 1024)}' /proc/meminfo)"
  if (( available < 3000 )) && [[ "${PAAS_DEV_IGNORE_MEMORY:-}" != 1 ]]; then
    echo "ERROR: ${available} MB of memory available, about 3000 are needed. Stop other containers, or set PAAS_DEV_IGNORE_MEMORY=1." >&2
    exit 1
  fi
  echo "==> Creating cluster $CLUSTER"
  k3d cluster create --config infra/scripts/dev/k3d.yaml
else
  k3d cluster start "$CLUSTER"
fi

mkdir -p .kube
(umask 077; k3d kubeconfig get "$CLUSTER" > "$KUBECONFIG")
kubectl wait --for=condition=Ready node --all --timeout=120s
kubectl -n kube-system create configmap paas-environment --from-literal=name=dev --dry-run=client -o yaml | kubectl apply -f -

echo "==> Importing the platform images"
mapfile -t IMAGES < <(for project in platform-shared platform-dashboard; do
  kubectl kustomize "infra/k3s/environments/dev/$project"
done | sed -nE 's/^ *(- )?image: (ghcr\.io\/lamallamadel\/[^ ]+).*/\2/p' | sort -u)
for image in "${IMAGES[@]}"; do
  docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image"
done
k3d image import --cluster "$CLUSTER" "${IMAGES[@]}"

echo "==> Creating missing secrets"
for project in platform-shared platform-dashboard; do
  kubectl apply -f "infra/k3s/projects/$project/namespace.yaml"
done
python3 infra/scripts/dev/create-secrets.py

echo "==> Deploying"
bash infra/scripts/deploy/apply-project.sh platform-shared "$KUBECONFIG"
for name in postgres redis object-storage event-bus auth; do
  kubectl -n platform-shared rollout status "deployment/$name" --timeout=300s
done
kubectl -n platform-shared wait --for=condition=Complete job/provision-paas-realm --timeout=180s
bash infra/scripts/deploy/apply-project.sh platform-dashboard "$KUBECONFIG"
for name in paas-control-plane paas-control-plane-operations-worker paas-dashboard; do
  kubectl -n platform-dashboard rollout status "deployment/$name" --timeout=180s
done

cat <<TXT

Ready: http://dashboard.dev.local
Add this line to the hosts file once:  127.0.0.1 dashboard.dev.local auth.dev.local
Cluster:   export KUBECONFIG=$KUBECONFIG PAAS_ENV=dev
Login:     paas-admin, with the password given by
           kubectl -n platform-shared get secret auth-secret -o jsonpath='{.data.PAAS_ADMIN_PASSWORD}' | base64 -d
TXT
