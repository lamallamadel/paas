# PLATFORM STATE MATRIX

Ce document décrit l’état réel de la plateforme tel qu’il apparaît dans le repo.

Il permet de distinguer clairement :

- implémenté
- partiellement implémenté
- planifié

## Legend

| Status | Meaning |
|------|------|
| implemented | présent dans le repo et exploitable |
| partial | présent mais incomplet |
| planned | décidé mais pas encore matérialisé |

---

# Infrastructure

| Component | Status | Location | Notes |
|----------|--------|---------|------|
| Hetzner network | implemented | terraform/environments/dev | réseau privé défini |
| Hetzner servers | implemented | terraform/environments/dev | control + workers |
| Terraform env | implemented | infra/terraform | dev env uniquement |
| Terraform modules | planned | n/a | non modularisé encore |

---

# Kubernetes Platform

| Component | Status | Location | Notes |
|----------|--------|---------|------|
| K3s cluster | implemented | infra/k3s | bootstrap/reconciliation et récupération kubeconfig prouvés via scripts repo |
| Traefik ingress | implemented | infra/k3s | exposition workloads |
| namespace isolation | implemented | project manifests | un namespace par projet |
| network policies | implemented | project manifests | deny-all + exceptions |
| resource quotas | implemented | project manifests | quotas par projet |

---

# Operations

| Component | Status | Location | Notes |
|----------|--------|---------|------|
| Headlamp | implemented | infra/k3s/ops/headlamp | UI cluster |
| runbooks | partial | docs/operations | encore incomplet |
| validation tooling | implemented | .github/workflows/repo-validation.yml | validation YAML / kustomize / structure projets / secrets / scripts / Terraform présente |

---

# Workloads

| Component | Status | Location | Notes |
|----------|--------|---------|------|
| project-pilot | implemented | infra/k3s/projects/project-pilot | workload test |
| ghost-registry | implemented | infra/k3s/projects/project-ghost-registry | registry workload avec imagePullSecret externe confirmé |
| ghost-deployments | implemented | infra/k3s/projects/project-ghost-deployments | workload matérialisé avec ConfigMap/Secret/PVC/Ingress versionnés |
| ghost-gateway | partial | infra/k3s/projects/ghost-gateway | bundle gateway / middlewares Traefik versionné dans le repo, runtime non prouvé dans le cluster |

---

# Shared Services

| Component | Status | Notes |
|----------|--------|------|
| PostgreSQL | implemented | matérialisé dans `platform-shared` |
| Redis | implemented | matérialisé dans `platform-shared` |
| MinIO | implemented | matérialisé dans `platform-shared` |
| auth service | implemented | Keycloak matérialisé dans `platform-shared` |
| event bus | implemented | NATS matérialisé dans `platform-shared` |
| platform-observability foundation | implemented | namespace/quota/limits/networkpolicy matérialisés |
| Prometheus | implemented | Prometheus déployé dans `platform-observability` |
| Grafana | implemented | Grafana déployé dans `platform-observability` avec datasources Prometheus et Loki |
| Loki | implemented | Loki déployé dans `platform-observability` avec ingestion logs via Promtail |
| Promtail | implemented | Promtail DaemonSet avec `kubernetes_sd_configs`, labels namespace/pod/container/node et envoi vers Loki |
| backup system | implemented | scripts PostgreSQL et object-storage présents et exécutés en dev |
| restore testing | implemented | restore PostgreSQL vérifié en base temporaire, restore object-storage vérifié sur bucket/fichier test |

---

# Security / Secrets

| Component | Status | Notes |
|----------|--------|------|
| secrets governance | partial | secrets applicatifs sortis du repo et du base kustomize, provisioning dev documenté, outillage Infisical + script de sync présents, rotation/industrialisation avancée non encore fixées |

---

# Platform Extensions (target)

| Component | Status | Notes |
|----------|--------|------|
| custom PaaS layer | planned | orchestration layer |
| custom runner | planned | job execution |
| Zero-Trust layer | planned | network / identity |

---

# Reading rule

Ce document doit rester synchronisé avec :

- PLATFORM-ROADMAP.md
- BOOTSTRAP-CHECKLIST.md

Si un composant change d’état, ce fichier doit être mis à jour.
