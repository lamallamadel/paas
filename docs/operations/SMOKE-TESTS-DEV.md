# Smoke Tests — Dev

## Purpose
Ce document décrit les smoke tests minimaux après application des projets sur le cluster dev.

## Scope
Les smoke tests actuels couvrent :
- rollout status des Deployments
- lecture des Ingress
- tentative HTTP simple sur les hosts ingress

## Limitations
Ces smoke tests ne remplacent pas :
- de vrais tests applicatifs
- de vrais tests métier
- des checks d’authentification
- des validations de contenu avancées

## Commandes

### Valider un projet avec smoke checks
    bash infra/scripts/deploy/validate-project.sh <project-name>

### Valider tous les projets
    bash infra/scripts/deploy/validate-all-projects.sh

### Smoke dédié Ghost Registry
    bash infra/scripts/ci/check-ghost-registry-api.sh

### Seed dev Ghost Registry
    infra/scripts/deploy/run-ghost-registry-seed.sh

## Reading rule
- un rollout OK confirme qu’un Deployment Kubernetes a convergé
- un HTTP 200/3xx/4xx peut déjà prouver qu’un ingress répond
- l’attendu HTTP peut dépendre du projet
- `project-ghost-registry` attend `404` sur `/` au niveau ingress, mais `200` sur `/health`, `/api/extensions` et `/api/categories`
- une erreur DNS ou timeout signale un problème de résolution, d’exposition ou de routage
