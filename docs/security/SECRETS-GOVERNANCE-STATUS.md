# Secrets Governance Status

## Current state

Le repo contient déjà certains objets Kubernetes `Secret` versionnés.
Cependant, ces manifests ne constituent pas à eux seuls une stratégie de gestion des secrets exploitable en production.

## Distinction required

Il faut distinguer :

- secret manifest versionné
- placeholder de développement
- vraie valeur provisionnée hors repo
- stratégie industrialisée de secret management

## Current reading of the repo

### Present in repo
- certains projets contiennent des `Secret` Kubernetes versionnés
- ces secrets permettent de matérialiser le shape attendu du runtime

### Not yet solved globally
- rotation des secrets
- injection sécurisée des vraies valeurs
- séparation dev / prod
- provisioning automatisé
- stratégie outillée de secret management

## Interpretation rule

Un projet ne doit pas être considéré comme “production-ready” seulement parce qu’un `Secret` manifest est présent dans le repo.

La présence d’un `Secret` versionné signifie seulement :
- qu’une dépendance de configuration sensible existe
- que le shape de cette dépendance est partiellement documenté

Elle ne prouve pas :
- que la vraie valeur est correctement provisionnée
- que la gestion du cycle de vie du secret est maîtrisée

## Status by level

### Repo level
Statut : partial

### Project level
- `project-ghost-registry` : partial
- `project-ghost-deployments` : partial
- `project-pilot` : à vérifier selon la nature réelle des variables injectées

## Target state
À terme, il faudra choisir et documenter une stratégie claire, par exemple :

- secrets provisionnés manuellement par runbook strict
- secrets injectés par pipeline
- external secrets operator
- sealed secrets
- autre mécanisme explicitement retenu

## Governance rule
Tant que cette décision n’est pas prise et matérialisée, la gouvernance des secrets du repo doit être considérée comme partielle.
