# Secrets Governance Status

## Current state

Les secrets applicatifs des projets trackés ne sont plus versionnés dans le repo.
Le provisioning dev minimal est désormais documenté hors repo via un runbook dédié.
Cependant, cela ne constitue pas encore à lui seul une stratégie de gestion des secrets pleinement industrialisée.

## Distinction required

Il faut distinguer :

- secret manifest versionné
- placeholder de développement
- vraie valeur provisionnée hors repo
- stratégie industrialisée de secret management

## Current reading of the repo

### Present in repo
- les `Secret` applicatifs ne sont plus embarqués dans les kustomize de base des projets trackés
- le provisioning hors repo est documenté dans `docs/operations/SECRETS-PROVISIONING-DEV.md`
- le contrôle CI `infra/scripts/ci/check-secret-governance.py` scanne les manifests YAML dans tout l’arbre de chaque projet, y compris les sous-dossiers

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
- `platform-shared` : partial — secrets applicatifs externalisés du repo de base, provisioning manuel dev documenté, pas encore de mécanisme outillé
- `project-ghost-registry` : partial — secret applicatif externalisé du repo de base, provisioning manuel dev documenté, pas encore de mécanisme outillé
- `project-ghost-deployments` : partial — secret applicatif externalisé du repo de base, provisioning manuel dev documenté, pas encore de mécanisme outillé
- `project-pilot` : aucun `Secret` Kubernetes versionné détecté à ce stade

## Target state
À terme, il faudra choisir et documenter une stratégie claire, par exemple :

- secrets provisionnés manuellement par runbook strict
- secrets injectés par pipeline
- external secrets operator
- sealed secrets
- autre mécanisme explicitement retenu

## Governance rule
Tant que cette décision n’est pas prise et matérialisée, la gouvernance des secrets du repo doit être considérée comme partielle.
