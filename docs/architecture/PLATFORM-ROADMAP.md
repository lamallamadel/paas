# PLATFORM ROADMAP

## Règle de lecture
Cette roadmap décrit la cible progressive.
Un élément listé dans une phase ne signifie pas automatiquement qu’il est déjà matérialisé dans le repo.

## Snapshot courant
### Déjà visible dans le repo
- Terraform dev Hetzner
- structure K3s
- conventions d’onboarding
- exposition via Traefik
- Headlamp
- workloads :
  - `project-pilot`
  - `project-ghost-registry`
  - `project-ghost-deployments`

### Encore non matérialisé complètement dans le repo
- PostgreSQL
- Redis
- MinIO
- Prometheus / Grafana
- Loki
- WireGuard
- stratégie de secrets industrialisée
- backup / restore opérés
- bootstrap cluster bout en bout
- composants custom PaaS / Runner / Zero-Trust

## Phase A — Fondation exploitable
Livrer :
- Hetzner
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

## Phase D — Durcissement
Livrer :
- HA sélective
- pooling DB
- isolation renforcée
- gouvernance des secrets
- registry privé ou CI auto-hébergée si justifié
- backup / restore réellement testés

Critères de sortie :
- panne simple non catastrophique traitée proprement
- restauration testée au moins sur les briques critiques
- le repo et l’exploitation convergent vers un vrai modèle de plateforme

## Phase E — Optimisation
Livrer :
- scaling ciblé
- tracing si besoin réel
- service mesh si besoin réel
- nœud IA dédié si nécessaire
