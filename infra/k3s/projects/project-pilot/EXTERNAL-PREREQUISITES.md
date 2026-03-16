# External Prerequisites — project-pilot

## Current reading from manifests

Les manifests du projet matérialisent déjà dans ce dossier :

- ConfigMap
- Deployment
- Service
- Ingress
- NetworkPolicies

Aucun `imagePullSecret` externe n’est confirmé par les manifests actuellement versionnés.

## Current status

Le projet sert de workload pilote pour valider le pattern d’onboarding.
À ce stade, aucun prérequis externe manuel spécifique n’est explicitement confirmé, hors prérequis généraux du cluster :

- cluster K3s accessible
- contrôleur Traefik présent
- DNS / hostnames cohérents avec l’ingress
- stratégie cluster compatible avec les manifests déployés

## Governance note

Même en l’absence de prérequis externe spécifique confirmé, ce fichier reste utile pour conserver une convention homogène entre tous les projets trackés du repo.
