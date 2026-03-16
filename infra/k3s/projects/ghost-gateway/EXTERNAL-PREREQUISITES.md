# External Prerequisites — ghost-gateway

## Known external prerequisites

### Traefik controller
Le projet suppose la présence d’un ingress/controller Traefik dans le cluster.

### Traefik Middleware CRD
Le projet versionne des middlewares Traefik.
Le cluster doit donc disposer des CRDs Traefik compatibles avec ces manifests.

## Current reading
Le projet est matérialisé dans le repo comme bundle de routage / middleware.
Il ne suit pas le profil d’un projet applicatif classique avec Deployment + Service.

## Status
Projet implémenté côté repo, avec dépendance explicite au contrôleur / CRDs Traefik du cluster.
