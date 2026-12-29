#!/usr/bin/env bash
# On a throwaway dev cluster: builds an image from a public repository, in the namespace of
# the builds and with its network rules, and publishes it to a registry inside the cluster.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/deploy/environment.sh
require_environment "${KUBECONFIG:?}"
[[ "$PAAS_ENV" == dev ]] || { echo "ERROR: only for the dev cluster" >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "==> Temporary registry, that only this check lets the builds reach"
kubectl create namespace registry-check
kubectl -n registry-check run registry --image=registry:3.0.0
kubectl -n registry-check wait --for=condition=Ready pod/registry --timeout=90s
address="$(kubectl -n registry-check get pod registry -o jsonpath='{.status.podIP}')"

echo "==> A build reaches the Internet, and nothing inside the cluster"
kubectl -n platform-builds run probe --image=busybox:1.37 --restart=Never --command -- sh -c "
  sleep 3
  nc -z -w 5 github.com 443 && echo internet=open || echo internet=closed
  nc -z -w 3 kubernetes.default.svc.cluster.local 443 && echo api=open || echo api=closed
  nc -z -w 3 $address 5000 && echo cluster=open || echo cluster=closed"
kubectl -n platform-builds wait --for=jsonpath='{.status.phase}'=Succeeded pod/probe --timeout=90s
result="$(kubectl -n platform-builds logs probe | tr '\n' ' ')"
kubectl -n platform-builds delete pod probe --wait=false
echo "$result"
[[ "$result" == "internet=open api=closed cluster=closed " ]]

kubectl apply -f - <<'YAML'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: registry-check, namespace: platform-builds}
spec:
  podSelector: {}
  policyTypes: [Egress]
  egress:
    - to: [{namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: registry-check}}}]
YAML

contract() {
  cat > "$WORK/hello.app.yaml" <<YAML
name: hello
namespace: project-hello
image: "<will-be-set-by-build>"
port: 8080
healthPath: /
source:
  type: git
  repo: https://github.com/docker-library/hello-world.git
  ref: 522bcd2faf422c60b9d20e64d7cd6d56600aec97
  context: $1
  registry: $address:5000/acme
YAML
}

echo "==> Build and publish"
contract amd64
bash infra/scripts/paas/build.sh "$WORK/hello.app.yaml" "$KUBECONFIG" "$PWD"
image="$(python3 -c 'import sys, yaml; print(yaml.safe_load(open(sys.argv[1]))["image"])' "$WORK/hello.app.yaml")"
[[ "$image" =~ ^"$address:5000/acme/hello@sha256:"[0-9a-f]{64}$ ]] || { echo "ERROR: unexpected image $image" >&2; exit 1; }
kubectl -n registry-check exec registry -- wget -q -O /dev/null \
  --header 'Accept: application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json' \
  "http://localhost:5000/v2/acme/hello/manifests/${image#*@}"

echo "==> A broken build says which step failed"
contract no-such-folder
if output="$(bash infra/scripts/paas/build.sh "$WORK/hello.app.yaml" "$KUBECONFIG" "$PWD" 2>&1)"; then
  echo "ERROR: this build should fail" >&2; exit 1
fi
# The folder is already missing when the base images are read from the Dockerfile.
grep -F "build failed at step: bases" <<<"$output"

kubectl -n platform-builds delete networkpolicy registry-check
kubectl delete namespace registry-check --wait=false
echo "OK: images are built outside the projects, without access to the cluster."
