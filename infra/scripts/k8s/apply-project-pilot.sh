#!/usr/bin/env bash
set -euo pipefail

kubectl apply -k infra/k3s/projects/project-pilot
