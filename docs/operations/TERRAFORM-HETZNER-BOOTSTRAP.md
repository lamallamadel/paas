# Terraform Hetzner Bootstrap

## Préparation
1. installer terraform
2. exporter le token Hetzner :
   export TF_VAR_hcloud_token=...

## Fichiers
- infra/terraform/environments/dev/providers.tf
- infra/terraform/environments/dev/variables.tf
- infra/terraform/environments/dev/locals.tf
- infra/terraform/environments/dev/main.tf
- infra/terraform/environments/dev/outputs.tf
- infra/terraform/environments/dev/terraform.tfvars.example

## Commandes
cd infra/terraform/environments/dev
terraform init
terraform validate
terraform plan -var-file=terraform.tfvars.example

## Règles
- ne jamais commiter de token
- garder terraform.tfvars réel hors versionning
- introduire les ressources Hetzner progressivement
