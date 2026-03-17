# Infisical Integration

Infisical is used as the platform secret manager.

Secrets are NOT stored in the repository.

Secrets are retrieved from Infisical and injected into Kubernetes
during deployment.

Flow:

Infisical
   ↓
infisical CLI
   ↓
kubectl create secret
   ↓
Kubernetes workloads
