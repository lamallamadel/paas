#!/usr/bin/env bash
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"

kubectl delete -k infra/k3s/projects/project-pilot --ignore-not-found=true
