# Secrets Policy

## Principes
- aucun secret en clair dans le repo
- aucun secret dans les fichiers Terraform versionnés
- aucun secret dans les manifests K8s versionnés
- les secrets sont injectés au runtime ou via mécanisme dédié

## Règles
1. un projet ne lit jamais les secrets d’un autre projet
2. les secrets plateforme et les secrets projet sont séparés
3. toute clé d’accès a un propriétaire explicite
4. toute rotation doit être documentée
5. tout secret doit avoir une convention de nommage

## Conventions de nommage
### secrets plateforme
- platform/<domain>/<name>

Exemples :
- platform/db/postgres-admin
- platform/objectstorage/minio-root
- platform/ingress/acme-account

### secrets projet
- project/<project>/<domain>/<name>

Exemples :
- project/pilot/app/env
- project/pilot/db/app-user
- project/pilot/api/external-token
