# Terraform Hetzner Network

## Ce palier crée
- 1 réseau privé Hetzner
- 1 subnet cloud
- 1 serveur control-plane
- 2 serveurs workers
- attachement des serveurs au subnet privé

## Commandes
cd infra/terraform/environments/dev
terraform init
terraform fmt
terraform validate
terraform plan -var-file=terraform.tfvars.example

## Notes
- garder le token dans TF_VAR_hcloud_token
- garder les vrais ssh_keys dans un tfvars local non commité
- ne pas appliquer sans vérifier les coûts et les types de serveurs
