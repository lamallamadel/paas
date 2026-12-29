# Terraform

Aucune infrastructure n’est décrite ici pour le moment : les premiers serveurs ont été
abandonnés avec leur fournisseur. La description du staging OVHcloud arrivera dans
`environments/staging` (voir `docs/architecture/ADR-0014-ovhcloud-and-environments.md`).

## Règles
- un environnement = un point d’entrée Terraform
- aucun secret en clair dans le code
- aucun cache Terraform, fichier `terraform.tfvars` ou state dans le repo
- la documentation reflète l’arborescence réelle
