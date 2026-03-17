# External Prerequisites — project-ghost-registry

## Known external prerequisites

### `ghcr-pull-secret`
Usage :
- pull d’images privées depuis GitHub Container Registry

Observation :
- référencé par le workload
- non créé dans ce dossier à ce stade

Conséquence :
- le déploiement dépend d’une préparation externe du namespace ou du cluster

### `ghost-registry-secret`
Usage :
- injection de `REGISTRY_API_KEY` consommée par le deployment

Observation :
- le deployment référence `ghost-registry-secret`
- ce secret ne doit plus être versionné dans le kustomize de base

Conséquence :
- le namespace doit être préparé avec ce `Secret` avant application du workload

## Status
Projet fonctionnel côté manifests, mais non totalement autonome tant que ces prérequis restent externes.
