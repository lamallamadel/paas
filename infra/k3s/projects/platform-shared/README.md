# Platform Shared

## Rôle
Namespace partagé pour les briques mutualisées internes de plateforme.

## Statut
Implémenté et validé sur le cluster dev.

## Briques matérialisées
- redis
- postgres
- object-storage
- auth service
- event bus

## Endpoints internes validés
- `redis.platform-shared.svc.cluster.local:6379`
- `postgres.platform-shared.svc.cluster.local:5432`
- `object-storage.platform-shared.svc.cluster.local:9000`
- `object-storage.platform-shared.svc.cluster.local:9001`
- `auth.platform-shared.svc.cluster.local:8080`
- `event-bus.platform-shared.svc.cluster.local:4222`
- `event-bus.platform-shared.svc.cluster.local:6222`
- `event-bus.platform-shared.svc.cluster.local:8222`

## Contrôles opératoires
- validation standard :
  `bash infra/scripts/deploy/validate-project.sh platform-shared`
- smoke dédié :
  `bash infra/scripts/smoke/platform-shared.sh`

## Notes d'exploitation dev
- services internes uniquement à ce stade
- pas d'ingress public par défaut
- persistance explicite pour `redis`, `postgres`, `object-storage`
- `auth` repose sur Keycloak + Postgres shared
- `event-bus` repose sur NATS avec monitor HTTP exposé en interne
- une network policy interne autorise explicitement les flux east-west dans le namespace
- secrets dev matérialisés dans les manifests versionnés du périmètre `platform-shared`

## Sous-dossiers
- `redis/`
- `postgres/`
- `object-storage/`
- `auth/`
- `event-bus/`
