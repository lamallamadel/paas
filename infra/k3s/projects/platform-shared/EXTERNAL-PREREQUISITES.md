# External Prerequisites — platform-shared

À confirmer avant matérialisation des workloads :
- secrets applicatifs hors repo
- politique de sauvegarde / restauration
- sizing stockage par service
- choix exact des images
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

### `object-storage-secret`
Usage :
- injection de `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` consommés par le deployment `object-storage`

Observation :
- le deployment référence `object-storage-secret`
- ce secret ne doit plus être versionné dans le kustomize de base

Conséquence :
- le namespace `platform-shared` doit être préparé avec ce `Secret` avant application de `object-storage`
