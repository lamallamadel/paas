# Ghost Registry — K8s Migration

## Hypothèses
- Ghost Registry reste en 1 replica
- SQLite reste dans /data/registry.db
- Les packages restent persistés dans /app/packages
- L'image doit être buildée et poussée avant déploiement

## Points d'attention
- ne pas passer à plusieurs replicas tant que SQLite est conservé
- vérifier que l'image expose bien le service HTTP sur 3000
- vérifier la persistance après redémarrage du pod

## Déploiement
kubectl apply -k infra/k3s/projects/project-ghost-registry

## Vérifications
kubectl get all -n project-ghost-registry
kubectl get pvc -n project-ghost-registry
kubectl get ingress -n project-ghost-registry
kubectl logs deploy/ghost-registry -n project-ghost-registry
