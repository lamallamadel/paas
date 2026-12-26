# PLATFORM STATE MATRIX

Ce document décrit l’état réel de la plateforme tel qu’il apparaît dans le repo et dans les validations runtime prouvées.

Il permet de distinguer clairement :

- implémenté
- partiellement implémenté
- planifié

## Legend

| Status | Meaning |
|------|------|
| implemented | présent dans le repo et prouvé exploitable |
| partial | présent mais incomplet ou non encore généralisé |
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
| ghost-gateway | implemented | infra/k3s/projects/ghost-gateway | brique Zero-Trust minimale prouvée pour les ingress Ghost |
| ghost ingress protection | implemented | ingress + middlewares Traefik | `project-ghost-registry` et `project-ghost-deployments` protégés par `ghost-gateway-ghost-zerotrust-chain@kubernetescrd` |
| ghost ingress auth validation | implemented | cluster runtime | `401` attendu sur ingress protégé + smoke applicatif interne OK |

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
| secrets governance | partial | secrets applicatifs sortis du repo et du base kustomize, Infisical branché et prouvé, catalogue central dev `infra/secrets/catalog.dev.yaml`, scripts de sync présents ; rotation/industrialisation avancée non encore fixées |
| Infisical integration | implemented | branché et prouvé en dev |
| secrets catalog | implemented | `infra/secrets/catalog.dev.yaml` |
| secret sync tooling | implemented | `infra/scripts/secrets/sync-infisical-secret.sh` et `infra/scripts/secrets/sync-all-from-catalog.sh` |
| Ghost Zero-Trust middlewares | implemented | middlewares présents dans le cluster : `ghost-auth`, `ghost-cors`, `ghost-ratelimit`, `ghost-secure-headers`, `ghost-zerotrust-chain` |
| project template | implemented | `_template` fournit namespace, quotas, limitrange, networkpolicy, service, deployment et ingress de base |
| runtime app template | partial | standard minimal désormais matérialisé dans `_template` et appliqué sur les workloads projet principaux ; convergence restante sur les workloads restants |
| health probes standard | partial | probes déjà présentes sur les workloads projet principaux et plusieurs shared services ; convergence restante sur le reste |
| pod security context | partial | profil minimal matérialisé dans `_template` et appliqué sur les workloads projet principaux ; reste à étendre au reste de la plateforme |
| Pod Security Admission | implemented | labels des namespaces | niveau `baseline` partout, sauf `platform-observability` (`privileged`, pour Promtail) et `infisical-system` (non défini) |
| pod resource policies | partial | requests / limits déjà présentes sur les workloads projet principaux et plusieurs shared services ; reste à compléter sur certains workloads |
| minimal alerting | planned | alertes minimales crash pods / restart loop / indisponibilité |
| secret drift detection | planned | vérifier la synchronisation Infisical -> cluster |
| deploy rollback tooling | planned | rollback simplifié pour workloads en dev |
| node health checks | planned | vérification automatisée état cluster dev |
| image tag policy | planned | empêcher l’usage de tags `latest` |

---

# Platform Extensions (target)

| Component | Status | Notes |
|----------|--------|------|
| custom PaaS layer | planned | orchestration layer |
| custom runner | planned | job execution |
| Zero-Trust layer | partial | prouvé pour les ingress Ghost, pas encore étendu au reste de la plateforme |

---

# Reading rule

Ce document doit rester synchronisé avec :

- PLATFORM-ROADMAP.md
- BOOTSTRAP-CHECKLIST.md
- REPO-STATUS.md

Si un composant change d’état, ce fichier doit être mis à jour.


## Auth convergence note

- Current dashboard target posture is `AUTH_MODE=required`.
- Live readiness additionally requires external provisioning of `KEYCLOAK_ISSUER`, `KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET`, and `NEXTAUTH_SECRET`.
- Placeholder-only secret manifests are scaffolding, not proof of runnable auth readiness.
