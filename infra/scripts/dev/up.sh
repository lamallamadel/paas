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
# k3d returns before the API always answers, and "wait" fails while no node is registered.
for _ in $(seq 45); do
  [[ -n "$(kubectl get nodes -o name 2>/dev/null)" ]] && kubectl get --raw=/readyz >/dev/null 2>&1 && break
  sleep 2
done
kubectl wait --for=condition=Ready node --all --timeout=120s
kubectl -n kube-system create configmap paas-environment --from-literal=name=dev --dry-run=client -o yaml | kubectl apply -f -

echo "==> Importing the platform images"
# Only what Deployments run: the example contracts embedded in ConfigMaps name other images.
mapfile -t IMAGES < <(for project in platform-shared platform-dashboard; do
  kubectl kustomize "infra/k3s/environments/dev/$project"
done | python3 -c '
import sys, yaml
images = set()
for doc in filter(None, yaml.safe_load_all(sys.stdin)):
    if doc["kind"] in ("Deployment", "CronJob"):
        spec = doc["spec"].get("jobTemplate", doc)["spec"]["template"]["spec"]
        images |= {c["image"] for c in spec["containers"] + (spec.get("initContainers") or [])}
print("\n".join(sorted(i for i in images if i.startswith("ghcr.io/lamallamadel/"))))')
printf ' - %s\n' "${IMAGES[@]}"
for image in "${IMAGES[@]}"; do
  docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image"
done
bash infra/scripts/dev/import-images.sh "$CLUSTER" "${IMAGES[@]}"

echo "==> Creating missing secrets"
for project in platform-shared platform-dashboard platform-builds; do
  kubectl apply -f "infra/k3s/projects/$project/namespace.yaml"
done
python3 infra/scripts/dev/create-secrets.py

echo "==> Deploying"
bash infra/scripts/deploy/apply-project.sh platform-shared "$KUBECONFIG"
kubectl -n platform-shared wait --for=condition=Available deployment --all --timeout=240s
kubectl -n platform-shared wait --for=condition=Complete job/provision-paas-realm --timeout=180s
bash infra/scripts/deploy/apply-project.sh platform-builds "$KUBECONFIG"
bash infra/scripts/deploy/apply-project.sh platform-dashboard "$KUBECONFIG"
kubectl -n platform-dashboard wait --for=condition=Available deployment --all --timeout=180s

cat <<TXT

Ready: http://dashboard.dev.local
Add this line to the hosts file once:  127.0.0.1 dashboard.dev.local auth.dev.local
Cluster:   export KUBECONFIG=$KUBECONFIG PAAS_ENV=dev
Login:     paas-admin, with the password given by
           kubectl -n platform-shared get secret auth-secret -o jsonpath='{.data.PAAS_ADMIN_PASSWORD}' | base64 -d
TXT
