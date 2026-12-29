# External Prerequisites — platform-shared

À confirmer avant matérialisation des workloads :
- secrets applicatifs hors repo
- politique de sauvegarde / restauration
- sizing stockage par service
- choix exact des images
- `ghcr-pull-secret` requis pour les images privées GHCR utilisées par `auth`
- éventuels imagePullSecrets

## Secrets externes explicitement requis

### `postgres-secret`
Usage :
- injection de `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` consommés par le deployment `postgres`

Observation :
- le deployment référence `postgres-secret`
- ce secret ne doit plus être versionné dans le kustomize de base

Conséquence :
- le namespace `platform-shared` doit être préparé avec ce `Secret` avant application de `postgres`

### `auth-secret`
Usage :
- injection de `KEYCLOAK_ADMIN`, `KEYCLOAK_ADMIN_PASSWORD`, `KC_DB_USERNAME`, `KC_DB_PASSWORD` consommés par le deployment `auth`

Observation :
- le deployment référence `auth-secret`
- ce secret ne doit plus être versionné dans le kustomize de base

Conséquence :
- le namespace `platform-shared` doit être préparé avec ce `Secret` avant application de `auth`

### `paas-backup-storage`
Usage :
- envoi des sauvegardes chiffrées, voir `docs/data/BACKUP-POLICY.md`
- le même secret existe dans `platform-dashboard`, d'où le worker le donne aux projets

Conséquence :
- sans lui, la sauvegarde de la nuit échoue et le dashboard le signale
