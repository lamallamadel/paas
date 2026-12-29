# REPO STATUS

## Nature réelle du repo
Le repo reflète actuellement une fondation de plateforme / cluster / onboarding projets, pas encore un PaaS complet au sens produit.

> L’ancien cluster n’existe plus (ADR-0014). Les preuves d’exécution ci-dessous datent de ce cluster et restent à refaire.

## Ce qui est effectivement présent
- documentation d’architecture et de gouvernance
- layout K3s
- Headlamp
- manifests projet pour :
  - `platform-shared`
  - `platform-observability`
  - `project-pilot`
  - `project-ghost-registry`
  - `project-ghost-deployments`
  - `ghost-gateway`

## Ce qui est prouvé comme baseline réelle
- bootstrap cluster prouvé depuis le repo
- `platform-observability` runtime OK :
  - Prometheus
  - Grafana
  - Loki
  - Promtail
- secrets applicatifs sortis du repo et des base kustomize
- Infisical branché et prouvé
- catalogue central des secrets dev disponible :
  - `infra/secrets/catalog.dev.yaml`
- scripts secrets présents :
  - `infra/scripts/secrets/sync-infisical-secret.sh`
  - `infra/scripts/secrets/sync-all-from-catalog.sh`
- backup/restore baseline dev prouvés :
  - PostgreSQL backup OK
  - PostgreSQL restore vérifié sur base temporaire
  - object-storage backup OK
  - object-storage restore vérifié sur bucket/fichier test
- `ghost-gateway` runtime prouvé
- `ghost-gateway` sert de brique Zero-Trust minimale pour les ingress Ghost
- middlewares présents dans le cluster :
  - `ghost-auth`
  - `ghost-cors`
  - `ghost-ratelimit`
  - `ghost-secure-headers`
  - `ghost-zerotrust-chain`
- ingress `project-ghost-registry` et `project-ghost-deployments` protégés par :
  - `traefik.ingress.kubernetes.io/router.middlewares: ghost-gateway-ghost-zerotrust-chain@kubernetescrd`
- validations Ghost OK :
  - `401` attendu sur ingress protégé
  - smoke applicatif interne OK

## Ce qui semble déjà fait
- routage par Traefik
- isolation par namespace
- quotas / limit ranges
- policies réseau explicites
- premiers workloads onboardés
- shared services `platform-shared` matérialisés
- foundation `platform-observability` matérialisée

## Ce qui reste à faire
- rotation / industrialisation avancée des secrets
- extension du Zero-Trust au-delà du périmètre Ghost ingress
- WireGuard
- composants custom PaaS / Runner
- convergence des probes Kubernetes standardisées
- extension du securityContext minimal pour pods
- complétion des ressources requests / limits explicites
- alerting minimal plateforme
- vérification dérive secrets Infisical -> cluster
- rollback simple des déploiements
- contrôle policy image tag (pas de `latest`)
- script de santé nodes cluster
- généralisation du template runtime applicatif partagé

## Ce qui doit être corrigé immédiatement
- garder le repo comme source déclarative durable
- documenter clairement l’écart entre vision cible et état réel
- maintenir l’alignement entre preuve runtime, checklist opératoire et docs d’état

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
- flux PaaS local contract-driven étendu :
  - `infra/scripts/paas/paas.sh create`
  - `infra/scripts/paas/paas.sh validate`
  - `infra/scripts/paas/paas.sh doctor`
  - `infra/scripts/paas/paas.sh ps`
  - `infra/scripts/paas/paas.sh info`
  - `infra/scripts/paas/paas.sh rm`
- `rm` supprime les ressources Kubernetes et le bundle rendu local
- `rm --purge` supprime aussi le fichier de contrat YAML
- `pod` retourne le nom d’un pod de l’application à partir du label `app.kubernetes.io/name`
- `exec` permet d’exécuter une commande dans le premier pod prêt de l’application, avec erreur explicite si le conteneur n’est pas Ready
- `describe` affiche le déploiement, la liste des pods et le `kubectl describe` du pod Ready sélectionné en priorité
- `events` affiche les événements Kubernetes du namespace applicatif, triés par temps, pour le diagnostic rapide
- `logs --previous` permet de demander les logs du conteneur précédent du pod sélectionné, avec erreur explicite si aucun conteneur précédent n existe
- documentation du flux PaaS local ajoutée dans :
  `infra/platform-contract/README.md`

## platform-observability
- status: implemented
- components: Prometheus, Grafana, Loki, Promtail
- validation: `bash infra/scripts/deploy/validate-project.sh platform-observability`
- grafana datasources: `prometheus`, `loki`
- log shipping: `Promtail` via `kubernetes_sd_configs`
- labels available in Loki: `namespace`, `pod`, `container`, `node`, `job`, `stream`, `filename`

## Commits récents utiles
- `5b4c58e` security: enforce ghost zero-trust gateway and validate protected ingresses
- `fbdcc0d` ops: extend project validation for traefik middleware gateway profile
- `bed2123` ops: add postgres and object-storage backup restore scripts


## Auth convergence note

- Current dashboard target posture is `AUTH_MODE=required`.
- Live readiness additionally requires external provisioning of `KEYCLOAK_ISSUER`, `KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET`, and `NEXTAUTH_SECRET`.
- Placeholder-only secret manifests are scaffolding, not proof of runnable auth readiness.
