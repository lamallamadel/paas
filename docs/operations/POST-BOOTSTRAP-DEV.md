# Post Bootstrap — Dev

## Purpose
Ce document décrit le flux opératoire minimal après récupération d’un kubeconfig fonctionnel sur le cluster dev.

## Scope
Ce flux couvre :
- application des projets K3s versionnés
- validation rapide par namespace
- lecture basique des ressources, ingress, pvc et événements
- contrôle explicite de santé des pods (Running/Ready ou Job Succeeded)
- smoke applicatif ciblé quand un projet dispose d'un contrôle dédié

## Preconditions
- cluster dev accessible
- kubeconfig local disponible
- bootstrap K3s déjà réconcilié

Référence :
- `infra/scripts/dev/up.sh` pour le cluster local
- `docs/operations/STAGING.md` pour le staging

## Scripts disponibles

### Apply one project
    bash infra/scripts/deploy/apply-project.sh <project-name>

### Validate one project
    bash infra/scripts/deploy/validate-project.sh <project-name>

Pour `project-ghost-registry`, la validation exécute aussi :
    bash infra/scripts/ci/check-ghost-registry-api.sh

Pour `project-ghost-deployments`, la validation exécute aussi :
    bash infra/scripts/ci/check-ghost-deployments-api.sh

Pour `platform-shared`, la validation exécute aussi :
    bash infra/scripts/smoke/platform-shared.sh

### Apply all tracked projects
    bash infra/scripts/deploy/apply-all-projects.sh

### Validate all tracked projects
    bash infra/scripts/deploy/validate-all-projects.sh

## Cluster visé
Aucun cluster n’est choisi par défaut. Il faut l’indiquer, au choix :

- avec `export KUBECONFIG=<chemin>`
- en second argument des scripts mono-projet, ou en premier argument des scripts all-projects

Sans cela, les scripts s’arrêtent avec `No cluster selected`.

Les scripts qui appliquent des manifests ou des secrets exigent aussi `PAAS_ENV` (`dev` ou `staging`), qui doit correspondre au nom enregistré dans le cluster (voir `infra/k3s/environments/README.md`).

## Typical dev flow

### 1. Reconcile all
    bash infra/scripts/deploy/reconcile-dev.sh

### 2. Or run step by step

#### Apply all
    bash infra/scripts/deploy/apply-all-projects.sh

#### Validate all
    bash infra/scripts/deploy/validate-all-projects.sh

### 3. Focus on one project if needed
    bash infra/scripts/deploy/validate-project.sh project-pilot

## Notes
- la validation fournie ici reste principalement orientée namespace / ressources K8s
- certains projets peuvent brancher un smoke applicatif dédié
- `project-ghost-registry` vérifie `/health`, `/api/extensions` et `/api/categories`
- `project-ghost-deployments` vérifie `/api/health`
- `platform-shared` vérifie redis, postgres, auth et event-bus
- ce flux sert à détecter rapidement les problèmes de namespace, pods, ingress, pvc, événements et les régressions HTTP minimales
