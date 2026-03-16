# Post Bootstrap — Dev

## Purpose
Ce document décrit le flux opératoire minimal après récupération d’un kubeconfig fonctionnel sur le cluster dev.

## Scope
Ce flux couvre :
- application des projets K3s versionnés
- validation rapide par namespace
- lecture basique des ressources, ingress, pvc et événements

## Preconditions
- cluster dev accessible
- kubeconfig local disponible
- bootstrap K3s déjà réconcilié

Référence :
- `docs/operations/CLUSTER-BOOTSTRAP-DEV.md`

## Scripts disponibles

### Apply one project
    bash infra/scripts/deploy/apply-project.sh <project-name>

### Validate one project
    bash infra/scripts/deploy/validate-project.sh <project-name>

### Apply all tracked projects
    bash infra/scripts/deploy/apply-all-projects.sh

### Validate all tracked projects
    bash infra/scripts/deploy/validate-all-projects.sh

## Default kubeconfig
Par défaut les scripts utilisent :

    .kube/paas-dev-k3s.yaml

Un autre chemin peut être fourni comme second argument pour les scripts mono-projet, ou comme premier argument pour les scripts all-projects.

## Typical dev flow

### 1. Apply all
    bash infra/scripts/deploy/apply-all-projects.sh

### 2. Validate all
    bash infra/scripts/deploy/validate-all-projects.sh

### 3. Focus on one project if needed
    bash infra/scripts/deploy/validate-project.sh project-pilot

## Notes
- la validation fournie ici est volontairement simple
- elle ne remplace pas des smoke tests applicatifs complets
- elle sert à détecter rapidement les problèmes de namespace, pods, ingress, pvc et événements
