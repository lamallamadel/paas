# REPO STATUS

## Nature réelle du repo
Le repo reflète actuellement une fondation de plateforme / cluster / onboarding projets, pas encore un PaaS complet au sens produit.

## Ce qui est effectivement présent
- documentation d’architecture et de gouvernance
- Terraform dev Hetzner
- layout K3s
- Headlamp
- manifests projet pour :
  - `platform-shared`
  - `platform-observability`
  - `project-pilot`
  - `project-ghost-registry`
  - `project-ghost-deployments`
  - `ghost-gateway`

## Ce qui semble déjà fait
- structure dev Hetzner amorcée
- routage par Traefik
- isolation par namespace
- quotas / limit ranges
- policies réseau explicites
- premiers workloads onboardés
- shared services `platform-shared` matérialisés
- foundation `platform-observability` matérialisée
- observability matérialisée avec `Prometheus`, `Grafana`, `Loki` et `Promtail`
- secrets applicatifs sortis du repo et des base kustomize
- provisioning dev des secrets documenté et outillé avec Infisical
- backup / restore baseline dev prouvés pour PostgreSQL et object-storage
- ghost-gateway matérialisé comme brique Zero-Trust minimale pour les ingress Ghost

## Ce qui reste à faire
- rotation / industrialisation avancée des secrets
- extension du Zero-Trust au-delà du périmètre Ghost ingress
- WireGuard
- composants custom PaaS / Runner

## Ce qui doit être corrigé immédiatement
- retirer du suivi git les fichiers locaux / sensibles / state
- garder le repo comme source déclarative durable
- documenter clairement l’écart entre vision cible et état réel

## Règle de lecture
Quand un document décrit une cible future, il ne faut pas le lire comme une preuve d’implémentation déjà effective.
Toujours distinguer :
- vision cible
- base réellement implémentée
- éléments encore planifiés


## Validation récente
- catalogue central des secrets dev disponible :
  `infra/secrets/catalog.dev.yaml`
- scripts backup / restore disponibles :
  `infra/scripts/backup/postgres-backup.sh`
  `infra/scripts/backup/postgres-restore.sh`
  `infra/scripts/backup/object-storage-backup.sh`
  `infra/scripts/backup/object-storage-restore.sh`
- restore PostgreSQL vérifié sur base temporaire de contrôle
- restore object-storage vérifié via bucket/fichier de test
- sync générique Infisical -> Kubernetes disponible :
  `infra/scripts/secrets/sync-infisical-secret.sh`
- sync bulk depuis catalogue disponible :
  `infra/scripts/secrets/sync-all-from-catalog.sh`
- `infra/scripts/deploy/validate-all-projects.sh` échoue désormais si une validation projet échoue
- `infra/scripts/deploy/validate-project.sh` supporte des attentes HTTP par projet et des smokes dédiés par projet
- `platform-shared` dispose d’un smoke shared-services dédié :
  `infra/scripts/smoke/platform-shared.sh`
- `project-ghost-registry` ajoute un smoke API dédié :
  `infra/scripts/ci/check-ghost-registry-api.sh`
- `project-ghost-deployments` ajoute un smoke API dédié :
  `infra/scripts/ci/check-ghost-deployments-api.sh`
- `project-ghost-registry` dispose d’un seed dev ad hoc hors kustomize de base :
  `infra/scripts/deploy/run-ghost-registry-seed.sh`
- flux opératoire unifié dev disponible :
  `infra/scripts/deploy/reconcile-dev.sh`

## platform-observability
- status: implemented
- components: Prometheus, Grafana, Loki, Promtail
- validation: `bash infra/scripts/deploy/validate-project.sh platform-observability`
- grafana datasources: `prometheus`, `loki`
- log shipping: `Promtail` via `kubernetes_sd_configs`
- labels available in Loki: `namespace`, `pod`, `container`, `node`, `job`, `stream`, `filename`
