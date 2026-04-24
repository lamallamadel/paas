# Infisical Operator — Automatic Secret Sync

The Infisical Kubernetes Operator watches InfisicalSecret CRDs and automatically
syncs secrets from Infisical into Kubernetes Secret resources.

## Flow

```
Infisical Cloud (source of truth)
       |
       | resyncInterval: 60s
       v
Infisical Operator (infisical-system namespace)
       |
       | creates / updates
       v
Kubernetes Secrets (per-namespace)
       |
       | auto-reload annotation
       v
Pod restart (deployment picks up new values)
```

## Prerequisites

1. **Helm install** (one-time):
   ```bash
   helm repo add infisical-helm-charts \
     'https://dl.cloudsmith.io/public/infisical/helm-charts/helm/charts/'
   helm repo update
   helm install infisical-operator infisical-helm-charts/secrets-operator \
     --namespace infisical-system --create-namespace
   ```

2. **Machine Identity** (in Infisical UI):
   - Organization Settings > Access Control > Machine Identities
   - Create identity: `k8s-operator-dev`
   - Add Auth Method: Universal Auth
   - Copy Client ID + Client Secret
   - Add identity to `paas` project with Viewer role

3. **Auth credentials** (in cluster):
   ```bash
   kubectl -n infisical-system create secret generic infisical-universal-auth \
     --from-literal=clientId="<CLIENT_ID>" \
     --from-literal=clientSecret="<CLIENT_SECRET>"
   ```

## Applying CRDs

```bash
kubectl apply -k infra/k3s/platform-secrets/infisical/
```

## Managed Secrets

| CRD | Namespace | K8s Secret |
|-----|-----------|------------|
| infisicalsecret-postgres | platform-shared | postgres-secret |
| infisicalsecret-object-storage | platform-shared | object-storage-secret |
| infisicalsecret-auth | platform-shared | auth-secret |
| infisicalsecret-ghost-registry | project-ghost-registry | ghost-registry-secret |
| infisicalsecret-ghost-deployments | project-ghost-deployments | ghost-deployments-secret |
| infisicalsecret-ghost-gateway | ghost-gateway | ghost-gateway-auth-secret |
| infisicalsecret-platform-dashboard | platform-dashboard | paas-dashboard-auth-secret |

## Auto-Reload

Deployments with `secrets.infisical.com/auto-reload: "true"` annotation
will automatically restart when their referenced secret changes.

## Fallback

The manual sync scripts still work as fallback:
```bash
bash infra/scripts/secrets/sync-all-from-catalog.sh
```

## Project Keycloak realm flow

For a project declaring Keycloak realm/client contract, the repo now provides the canonical dev bootstrap/apply flow:

```bash
bash infra/scripts/paas/paas.sh project keycloak-bootstrap infra/platform-contract/examples/acme.project.yaml
bash infra/scripts/paas/paas.sh project keycloak-apply infra/platform-contract/examples/acme.project.yaml
```

Operational intent:

- `project keycloak-bootstrap` prepares the project Keycloak dev secret catalog/bootstrap material;
- `project keycloak-apply` renders and applies the project realm provisioning bundle against the shared auth stack;
- this stays repo-first and uses the existing PaaS scripts rather than ad-hoc secret creation.
