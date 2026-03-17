# External Prerequisites — project-ghost-deployments

## Current reading from manifests

Les manifests du projet matérialisent déjà dans ce dossier :

- ConfigMap
- Secret
- PersistentVolumeClaims
- Service
- Ingress
- NetworkPolicies

Aucun `imagePullSecret` externe n’est confirmé par les manifests actuellement versionnés.

## Known external prerequisites

### `ghost-deployments-secret`
Usage :
- injection de `JWT_SECRET` consommée par le deployment

Observation :
- le deployment référence `ghost-deployments-secret`
- ce secret ne doit plus être versionné dans le kustomize de base

Conséquence :
- le namespace doit être préparé avec ce `Secret` avant application du workload

## Remaining caution

### Secret values
Le projet reste dépendant d’une bonne stratégie de provisioning des vraies valeurs de secrets.

Observation :
- le `Secret` requis doit être provisionné hors repo
- son absence bloque le démarrage correct du workload

Conséquence :
- le workload reste matérialisé côté manifests
- mais n’est pas autonome sans préparation externe du secret

## Status
Projet implémenté dans le repo côté manifests, avec prérequis externe explicite pour le secret applicatif.
