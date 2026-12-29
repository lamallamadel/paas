# Terraform

`environments/staging` décrit le staging OVHcloud : trois serveurs, leurs disques, le réseau privé, le
pare-feu, les buckets et leurs comptes. Procédure : `docs/operations/STAGING.md`.

- `terraform test` vérifie les règles de sécurité hors ligne, sans compte et sans rien créer.
- Les disques, les adresses publiques et les buckets sont protégés contre la suppression (`prevent_destroy`).

## Règles
- un environnement = un point d’entrée Terraform
- aucun secret en clair dans le code ; l’état en contient, il va dans un bucket privé
- aucun cache Terraform, fichier `terraform.tfvars` ou state dans le repo
- `apply` seulement après relecture du plan : il crée des ressources payantes
