# Pilot Deploy

## Apply order
1. namespace
2. quota / limitrange
3. network policies
4. configmap
5. deployment
6. service

## Command
kubectl apply -k infra/k3s/projects/project-pilot

## Checks
- kubectl get ns project-pilot
- kubectl get all -n project-pilot
- kubectl describe deploy pilot-app -n project-pilot
- kubectl logs deploy/pilot-app -n project-pilot
