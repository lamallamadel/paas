#!/usr/bin/env bash
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"

kubectl apply -k infra/k3s/projects/project-pilot
