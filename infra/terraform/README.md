# Terraform Layout

## Structure actuelle
Le repo utilise actuellement une structure simple centrée sur un point d’entrée environnemental :

- `environments/dev`
  - point d’entrée Terraform du socle dev Hetzner
  - providers
  - variables
  - firewall
  - serveurs
  - réseau
  - outputs

## Important
À ce stade, le repo ne matérialise pas encore de modules Terraform réutilisables du type :

- `modules/network`
- `modules/server`

Cette modularisation peut venir plus tard, mais elle ne doit pas être présentée comme déjà en place tant qu’elle n’existe pas réellement dans l’arborescence.

## Règles
- un environnement = un point d’entrée Terraform
- aucun secret en clair dans le code
- aucun cache Terraform ni fichier state dans le repo
- la structure documentée doit refléter fidèlement l’arborescence réelle
