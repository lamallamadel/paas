# Ghost Registry Migration — Ops Notes

## Namespace
project-ghost-registry

## Host dev
ghost-registry.dev.local

## Service
ghost-registry:3000

## Volumes persistants
- ghost-registry-data -> /data
- ghost-registry-packages -> /app/packages

## Pré-requis
- image registry buildée/pushée
- ligne image du deployment remplacée
- kubeconfig cluster dev chargé

## Commandes
kubectl apply -k infra/k3s/projects/project-ghost-registry
kubectl rollout status deployment/ghost-registry -n project-ghost-registry --timeout=180s
kubectl get pods -n project-ghost-registry -o wide
kubectl get ingress -n project-ghost-registry
