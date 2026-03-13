# Terraform Layout

## Structure
- modules/network : réseau privé et règles associées
- modules/server  : serveurs de base
- environments/dev: point d’entrée environnement de départ

## Règles
- un environnement = un point d’entrée Terraform
- les modules restent réutilisables
- aucun secret en clair dans le code
