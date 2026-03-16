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

## Remaining caution

### Secret values
Le projet reste dépendant d’une bonne stratégie de provisioning des vraies valeurs de secrets.

Observation :
- des `Secret` Kubernetes existent dans le repo
- des placeholders en repo ne constituent pas une stratégie d’exploitation suffisante à eux seuls

Conséquence :
- le workload est matériellement présent et largement autonome côté manifests
- mais la gouvernance des secrets reste un sujet transverse à durcir

## Status
Projet implémenté dans le repo côté manifests.
Pas de prérequis externe manuel explicitement confirmé à ce stade, hors gouvernance générale des secrets.
