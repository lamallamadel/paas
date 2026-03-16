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
- la route `/` ne sert pas de page d'accueil : un `404` sur `/` n'est pas un incident infra si `/health` répond

## Déploiement
kubectl apply -k infra/k3s/projects/project-ghost-registry

## Vérifications
kubectl get all -n project-ghost-registry
kubectl get pvc -n project-ghost-registry
kubectl get ingress -n project-ghost-registry
kubectl logs deploy/ghost-registry -n project-ghost-registry

## Vérifications HTTP attendues
- `GET /health` -> `200`
- `GET /api/extensions` -> `200`
- `GET /api/categories` -> `200`
- `GET /` -> `404` acceptable côté applicatif

## Données de démonstration
- le déploiement actuel ne seed pas automatiquement la base
- seed manuel possible dans le pod :
  `kubectl exec -n project-ghost-registry deploy/ghost-registry -- node /app/db/seed.js`
- seed piloté recommandé via :
  `infra/scripts/deploy/run-ghost-registry-seed.sh`
- le seed manuel a été validé en dev et persiste après redémarrage du deployment
- ne pas intégrer le Job de seed au kustomize de base tant que le seed n'est pas rendu explicitement idempotent

## Exploitation dev
- Job de seed ad hoc : `infra/k3s/projects/project-ghost-registry/jobs/seed-job.yaml`
- wrapper d'exécution : `infra/scripts/deploy/run-ghost-registry-seed.sh`
- garde-fou : le wrapper refuse de reseeder si la table `extensions` n'est pas vide, sauf avec `FORCE=1`
