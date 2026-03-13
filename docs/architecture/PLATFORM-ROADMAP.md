# PLATFORM ROADMAP

## Phase A — Fondation exploitable
Livrer :
- Hetzner
- réseau privé
- K3s
- Traefik
- PostgreSQL
- Redis
- MinIO
- Prometheus/Grafana
- Loki
- Terraform
- intégration initiale des composants propriétaires

Critères de sortie :
- un premier projet déployé
- TLS fonctionnel
- base provisionnée
- secrets gérés
- logs visibles
- dashboards visibles
- backup/restauration testés

## Phase B — Standardisation
Livrer :
- conventions d’onboarding
- templates de déploiement
- quotas et policies normalisés
- intégration propre du Runner
- intégration propre du PaaS

Critères de sortie :
- plusieurs projets peuvent être onboardés sans bricolage

## Phase C — Durcissement
Livrer :
- HA sélective
- pooling DB
- isolation renforcée
- gouvernance des secrets
- registry privé ou CI auto-hébergée si justifié

Critères de sortie :
- panne simple non catastrophique traitée proprement

## Phase D — Optimisation
Livrer :
- scaling ciblé
- tracing si besoin réel
- service mesh si besoin réel
- nœud IA dédié si nécessaire
