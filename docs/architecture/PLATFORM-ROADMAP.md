# PLATFORM ROADMAP

## Règle de lecture
Cette roadmap décrit la cible progressive.
Un élément listé dans une phase ne signifie pas automatiquement qu’il est déjà matérialisé dans le repo ou prouvé en runtime.

## Snapshot courant
### Déjà visible et prouvé
> Prouvé sur l’ancien cluster, qui n’existe plus (ADR-0014) : à refaire sur les nouveaux environnements.

- structure K3s
- bootstrap cluster prouvé depuis le repo
- conventions d’onboarding
- exposition via Traefik
- Headlamp
- shared services de base :
  - PostgreSQL
  - Redis
  - MinIO
  - Keycloak
  - NATS
- `platform-observability` runtime OK :
  - Prometheus
  - Grafana
  - Loki
  - Promtail
- workloads :
  - `project-pilot`
  - `project-ghost-registry`
  - `project-ghost-deployments`
  - `ghost-gateway`
- secrets applicatifs sortis du repo et des base kustomize
- Infisical branché et prouvé
- catalogue central des secrets :
  - `infra/secrets/catalog.dev.yaml`
- scripts de sync secrets :
  - `infra/scripts/secrets/sync-infisical-secret.sh`
  - `infra/scripts/secrets/sync-all-from-catalog.sh`
- backup/restore baseline dev prouvés :
  - PostgreSQL backup OK
  - PostgreSQL restore vérifié sur base temporaire
  - object-storage backup OK
  - object-storage restore vérifié sur bucket/fichier test
- Zero-Trust Ghost minimal prouvé :
  - middlewares cluster présents
  - ingress Ghost protégés
  - `401` attendu sur ingress + smoke interne OK

### Encore non matérialisé complètement dans le repo
- WireGuard
- composants custom PaaS / Runner
- extension du Zero-Trust au-delà du périmètre Ghost
- rotation / industrialisation avancée des secrets

## Phase A — Fondation exploitable
Livrer :
- OVHcloud (ADR-0014)
- réseau privé
- K3s
- Traefik
- Terraform
- onboarding initial de workloads réels
- premiers composants ops exploitables

Critères de sortie :
- un premier projet déployé
- exposition via ingress fonctionnelle
- conventions d’onboarding utilisables
- isolation projet de base effective
- repo nettoyé comme source déclarative durable

Statut observé :
- phase atteinte

## Phase B — Shared services minimaux
Livrer :
- PostgreSQL
- Redis
- MinIO
- stratégie de secrets praticable
- documentation des dépendances externes
- premiers runbooks d’exploitation

Critères de sortie :
- les workloads n’ont plus besoin de bricolages implicites majeurs
- les dépendances partagées sont identifiées et opérables
- les secrets ne reposent plus sur une gestion manuelle fragile

Statut observé :
- phase atteinte en baseline dev
- Infisical branché et prouvé
- catalogue central des secrets en place
- scripts de sync présents
- rotation / industrialisation avancée encore ouverte

## Phase C — Observabilité et standardisation
Livrer :
- Prometheus
- Grafana
- Loki
- conventions d’onboarding stabilisées
- templates de déploiement
- quotas et policies normalisés
- validation repo minimale en CI
- intégration propre du Runner
- intégration propre du PaaS

Critères de sortie :
- plusieurs projets peuvent être onboardés sans bricolage
- logs et métriques sont visibles
- la qualité déclarative du repo est contrôlée automatiquement

Statut observé :
- observabilité runtime prouvée
- validation repo présente
- backup/restore baseline dev prouvés
- intégration propre du Runner et du PaaS encore non faite

- stabilisation runtime PaaS dev encore à faire :
  - convergence du standard probes Kubernetes (readiness / liveness)
  - convergence des ressources pods explicites (requests / limits)
  - extension du securityContext minimal non-root
  - généralisation du template runtime applicatif partagé
  - alerting minimal sur crash pods / restart loop
  - détection de dérive secrets Infisical -> cluster
  - rollback simple des déploiements
  - contrôle policy image tag (pas de `latest`)
  - vérification santé nodes cluster dev

## Phase D — Durcissement
Livrer :
- HA sélective
- pooling DB
- isolation renforcée
- rotation et industrialisation avancée des secrets
- extension du Zero-Trust au-delà des ingress Ghost
- registry privé ou CI auto-hébergée si justifié

Critères de sortie :
- panne simple non catastrophique traitée proprement
- restauration testée au moins sur les briques critiques
- le repo et l’exploitation convergent vers un vrai modèle de plateforme

Statut observé :
- backup/restore baseline critique déjà prouvés en dev
- Zero-Trust minimal Ghost prouvé
- généralisation sécurité / résilience encore ouverte

## Phase E — Optimisation
Livrer :
- scaling ciblé
- tracing si besoin réel
- service mesh si besoin réel
- nœud IA dédié si nécessaire

## ADR complémentaires
- [ADR-0003 — Intégration de l’identité fédérale (Keycloak) dans le PaaS](./ADR-0003-federal-identity-keycloak.md)
- [ADR-0004 — RBAC plateforme et gouvernance des actions du PaaS](./ADR-0004-platform-rbac-and-action-governance.md)
