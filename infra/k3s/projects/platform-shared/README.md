# Platform Shared

## Rôle
Namespace partagé pour les briques mutualisées de plateforme.

## Briques visées
- redis
- postgres
- object-storage
- auth service
- event bus

## FQDN cibles
- redis.platform-shared.svc.cluster.local
- postgres.platform-shared.svc.cluster.local
- object-storage.platform-shared.svc.cluster.local
- auth.platform-shared.svc.cluster.local
- event-bus.platform-shared.svc.cluster.local

## Doctrine
- services internes uniquement à ce stade
- pas d'ingress public par défaut
- persistance explicite par PVC
- secrets hors repo ou injectés explicitement
- chaque brique aura son sous-dossier/manifests dédiés dans ce projet

## Prochaine étape
Matérialiser les 5 briques avec choix techniques explicites :
- redis
- postgres
- minio ou équivalent
- keycloak ou équivalent
- nats ou équivalent
