#!/usr/bin/env bash
set -euo pipefail

kubectl delete -k infra/k3s/projects/project-pilot --ignore-not-found=true
