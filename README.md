# paas

Repo d’infrastructure et de doctrine pour une plateforme PaaS self-hosted basée sur K3s + Traefik (hébergeur cible : OVHcloud), avec onboarding par projet Kubernetes.

## Ce que ce repo est

Ce repo contient principalement :

- documentation d’architecture, d’exploitation et de gouvernance
- manifests K3s pour quelques projets onboardés
- composants ops de base, notamment Headlamp

## Ce que ce repo n’est pas

Ce repo n’est pas aujourd’hui :

- le code source complet d’un produit PaaS custom
- un repo applicatif métier
- un repo déjà complet pour observabilité, data plane, backups et secrets management

## Lecture rapide

### Architecture

- `docs/architecture/ADR-0001-platform-foundation.md`
- `docs/architecture/PLATFORM-BLUEPRINT.md`
- `docs/architecture/PLATFORM-INVARIANTS.md`
- `docs/architecture/PLATFORM-ROADMAP.md`

### Opérations

- `docs/operations/BOOTSTRAP-CHECKLIST.md`
- `docs/operations/PROJECT-ONBOARDING.md`
- `docs/operations/EXPOSURE-CONVENTIONS.md`
- `docs/operations/K8S-VALIDATION.md`
- `docs/operations/REPO-STATUS.md`

### Données / sécurité / conventions

- `docs/data/BACKUP-POLICY.md`
- `docs/security/SECRETS-POLICY.md`
- `docs/standards/CONFIG-CONVENTIONS.md`
- `docs/standards/LABELING.md`

### Infra

- `infra/terraform/`
- `infra/k3s/`
- `infra/scripts/`

## État courant synthétique

Implémenté dans ce repo :

- layout K3s
- onboarding de projets par namespace
- policies réseau de base
- Traefik ingress pattern
- Headlamp côté ops
- projets présents : `project-pilot`, `project-ghost-registry`, `project-ghost-deployments`

Encore absent ou non matérialisé ici :

- infrastructure OVHcloud via Terraform (voir `docs/architecture/ADR-0014-ovhcloud-and-environments.md`)
- data plane complet : PostgreSQL, Redis, et stockage objet S3 externe (ADR-0015)
- observabilité complète : Prometheus, Grafana, Loki
- stratégie de secrets réellement industrialisée
- bootstrap cluster bout en bout
- CI/CD de validation du repo
- README de runbook détaillé par environnement

## Règle source-of-truth

Le repo doit contenir :

- le déclaratif durable
- la doctrine
- les conventions
- les manifests et templates utiles

Le repo ne doit pas contenir :

- kubeconfig locaux
- cache Terraform local
- fichiers `tfstate`
- artefacts machine spécifiques

## Prochaine lecture recommandée

1. `docs/operations/REPO-STATUS.md`
2. `docs/operations/DEPLOYMENT-RUNBOOK-DEV.md`
3. `docs/operations/CLUSTER-BOOTSTRAP-DEV.md`
4. `docs/operations/POST-BOOTSTRAP-DEV.md`
5. `docs/operations/SMOKE-TESTS-DEV.md`
6. `docs/operations/DNS-AND-INGRESS-DEV.md`
7. `docs/architecture/PLATFORM-BLUEPRINT.md`
8. `infra/k3s/README.md`
9. `infra/terraform/README.md`

## Exploitation dev récente

- `infra/scripts/deploy/validate-all-projects.sh` échoue maintenant si une validation projet échoue
- `project-ghost-registry` dispose d’un smoke API dédié :
  `infra/scripts/ci/check-ghost-registry-api.sh`
- `project-ghost-registry` dispose d’un seed dev ad hoc :
  `infra/scripts/deploy/run-ghost-registry-seed.sh`

