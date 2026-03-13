# Dev Hetzner Topology

## Objectif
Définir la topologie minimale exploitable pour un environnement dev/staging de plateforme.

## Cible retenue
- 1 control-plane
- 2 workers
- 1 réseau privé
- backups externalisés
- data placée sur les nœuds existants au départ si la charge reste faible

## Rôles
### control-plane
Responsabilités :
- k3s server
- traefik
- composants de contrôle plateforme
- admission/gouvernance

### worker-1
Responsabilités :
- workloads projets
- observabilité légère
- services internes

### worker-2
Responsabilités :
- workloads projets
- data plane léger selon charge
- traitements annexes

## Notes
- ne pas introduire de nœud data dédié tant que la charge réelle ne le justifie pas
- ne pas introduire de HA complexe au premier palier
- garder une trajectoire ouverte vers une topologie standard à 4 ou 5 nœuds
