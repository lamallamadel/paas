# Deployment Runbook — Dev

## Purpose
Ce document décrit le chemin opératoire minimal pour utiliser le repo en environnement dev sans supposer d’automatisation non présente.

## Reading rule
Ce runbook décrit :
- ce que le repo matérialise
- ce qui reste manuel
- l’ordre logique minimal

Il ne faut pas le lire comme une preuve que toute la chaîne est industrialisée.

## Phase 1 — Prepare infrastructure
Objectif :
- disposer du socle Hetzner dev défini par Terraform

Préconditions :
- credentials Hetzner disponibles hors repo
- variables Terraform locales prêtes
- poste opérateur capable d’exécuter Terraform

Référence :
- `infra/terraform/environments/dev`
- `infra/terraform/README.md`

## Phase 2 — Obtain cluster access
Objectif :
- disposer d’un accès kubeconfig valide au cluster dev

Observation :
- le repo ne doit pas versionner de kubeconfig réel
- l’accès cluster doit être obtenu hors repo puis utilisé localement

## Phase 3 — Verify cluster prerequisites
À vérifier avant déploiement workloads :
- cluster K3s accessible
- ingress controller Traefik disponible
- namespaces système requis présents si nécessaires
- storage dynamique ou stratégie PVC cohérente avec le cluster

## Phase 4 — Verify external prerequisites
Référence :
- `docs/operations/EXTERNAL-PREREQUISITES.md`

À vérifier :
- `ghcr-pull-secret` si requis par le workload
- secrets applicatifs réels
- DNS / hostnames / ingress readiness
- toute dépendance hors repo encore nécessaire

## Phase 5 — Apply project manifests
Référence :
- `infra/k3s/projects/`

Ordre logique minimal par projet :
1. namespace
2. quotas / limits
3. config / secret
4. pvc
5. deployment
6. service
7. ingress
8. network policies si non déjà intégrées par kustomization

## Phase 6 — Validate workload
Vérifications minimales :
- pods running
- service exposé correctement
- ingress routé
- volumes attachés si PVC requis
- variables runtime injectées comme attendu

Références :
- `docs/operations/K8S-VALIDATION.md`
- docs projet spécifiques

## Current limits
Le repo ne fournit pas encore de manière complète :
- bootstrap cluster bout en bout
- gestion industrialisée des secrets
- CI de validation déclarative
- orchestration complète des dépendances partagées

## Operational truth
Ce repo permet déjà de décrire et matérialiser une fondation dev crédible.
En revanche, l’opération reste encore partiellement manuelle et dépend de prérequis explicités dans la documentation.
