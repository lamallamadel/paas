#!/usr/bin/env bash
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"

NS="project-pilot"

echo "== namespace =="
kubectl get ns "${NS}"

echo
echo "== all resources =="
kubectl get all -n "${NS}"

echo
echo "== ingress =="
kubectl get ingress -n "${NS}"

echo
echo "== rollout status =="
kubectl rollout status deploy/pilot-app -n "${NS}" --timeout=120s

echo
echo "== service =="
kubectl get svc pilot-app -n "${NS}" -o wide

echo
echo "== endpoints =="
kubectl get endpoints pilot-app -n "${NS}" || true

echo
echo "== recent logs =="
kubectl logs deploy/pilot-app -n "${NS}" --tail=20
