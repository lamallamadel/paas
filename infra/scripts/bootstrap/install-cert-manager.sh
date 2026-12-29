#!/usr/bin/env bash
# Installs cert-manager, which asks Let's Encrypt for the certificates and renews them.
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/deploy/environment.sh
require_environment "$KUBECONFIG"

VERSION=v1.22.0
SHA256=31988d40b809e2a07393c3fbcb954601bc262fb50e2c6bfb394f8acf57a348fd
MANIFEST="$(mktemp)"
trap 'rm -f "$MANIFEST"' EXIT

curl -fsSL -o "$MANIFEST" "https://github.com/cert-manager/cert-manager/releases/download/${VERSION}/cert-manager.yaml"
echo "$SHA256  $MANIFEST" | sha256sum --check --quiet
kubectl apply --server-side --force-conflicts -f "$MANIFEST"
kubectl -n cert-manager wait --for=condition=Available deployment --all --timeout=240s
echo "OK: cert-manager $VERSION is ready"
