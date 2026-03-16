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

## Status
Projet fonctionnel côté manifests, mais non totalement autonome tant que ce prérequis reste externe.
