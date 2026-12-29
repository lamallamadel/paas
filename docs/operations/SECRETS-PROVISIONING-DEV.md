# Secrets Provisioning — Dev

## Purpose
Ce document décrit le provisioning manuel minimal des secrets applicatifs dev désormais attendus hors repo.

## Scope
Secrets concernés :
- `auth-secret` dans `platform-shared`
- `postgres-secret` dans `platform-shared`
- `object-storage-secret` dans `platform-shared`
- `ghost-deployments-secret` dans `project-ghost-deployments`
- `ghost-registry-secret` dans `project-ghost-registry`
- `ghcr-pull-secret` dans `project-ghost-registry` si image privée requise

## Rule
- ne pas committer de vraies valeurs dans le repo
- conserver les noms de `Secret` attendus par les deployments
- provisionner les secrets avant `apply-project.sh` ou `apply-all-projects.sh`

## Prerequisite
Kubeconfig local fonctionnel, par exemple :

    export KUBECONFIG=$PWD/.kube/<cluster>.yaml

## Commands

### platform-shared / postgres-secret

    kubectl -n platform-shared create secret generic postgres-secret \
      --from-literal=POSTGRES_DB='app' \
      --from-literal=POSTGRES_USER='app' \
      --from-literal=POSTGRES_PASSWORD='REPLACE_POSTGRES_PASSWORD' \
      --dry-run=client -o yaml | kubectl apply -f -

### platform-shared / object-storage-secret

    kubectl -n platform-shared create secret generic object-storage-secret \
      --from-literal=MINIO_ROOT_USER='minio' \
      --from-literal=MINIO_ROOT_PASSWORD='REPLACE_MINIO_ROOT_PASSWORD' \
      --dry-run=client -o yaml | kubectl apply -f -



## ⚠️ INVARIANT (CRITICAL)

When Keycloak uses the shared PostgreSQL instance:

- KC_DB_USERNAME MUST equal POSTGRES_USER
- KC_DB_PASSWORD MUST equal POSTGRES_PASSWORD

If this invariant is broken:
- Keycloak will fail to start
- error: "password authentication failed for user"

This is enforced by the sync validation script.


### platform-shared / auth-secret

    kubectl -n platform-shared create secret generic auth-secret \
      --from-literal=KEYCLOAK_ADMIN='admin' \
      --from-literal=KEYCLOAK_ADMIN_PASSWORD='REPLACE_KEYCLOAK_ADMIN_PASSWORD' \
      --from-literal=KC_DB_USERNAME='app' \
      --from-literal=KC_DB_PASSWORD='REPLACE_POSTGRES_PASSWORD' \
      # MUST match POSTGRES_PASSWORD
      --dry-run=client -o yaml | kubectl apply -f -

### project-ghost-deployments / ghost-deployments-secret

    kubectl -n project-ghost-deployments create secret generic ghost-deployments-secret \
      --from-literal=JWT_SECRET='REPLACE_GHOST_DEPLOYMENTS_JWT_SECRET' \
      --dry-run=client -o yaml | kubectl apply -f -

### project-ghost-registry / ghost-registry-secret

    kubectl -n project-ghost-registry create secret generic ghost-registry-secret \
      --from-literal=REGISTRY_API_KEY='REPLACE_GHOST_REGISTRY_API_KEY' \
      --dry-run=client -o yaml | kubectl apply -f -

### project-ghost-registry / ghcr-pull-secret

    kubectl -n project-ghost-registry create secret docker-registry ghcr-pull-secret \
      --docker-server=ghcr.io \
      --docker-username='REPLACE_GHCR_USERNAME' \
      --docker-password='REPLACE_GHCR_TOKEN' \
      --docker-email='REPLACE_EMAIL' \
      --dry-run=client -o yaml | kubectl apply -f -

## Verification

    kubectl get secret -n platform-shared
    kubectl get secret -n project-ghost-deployments
    kubectl get secret -n project-ghost-registry

## Notes
- `kubectl apply` permet la ré-application idempotente
- les noms de secrets doivent rester identiques aux références présentes dans les deployments
- ce runbook ne constitue pas encore une stratégie industrialisée
