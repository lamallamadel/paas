# PLATFORM BLUEPRINT

## 1. Objectif
Construire une plateforme mutualisée self-hosted capable d’héberger plusieurs projets avec isolation par projet, services communs partagés, sécurité explicite et observabilité native.

## 2. Principes
- mutualisation contrôlée
- isolation par défaut
- self-hosted first
- infrastructure programmable
- montée progressive
- intégration explicite des composants propriétaires

## 3. Plans d’architecture

### 3.1 Control Plane
Responsabilités :
- admission des projets
- routage
- identité et secrets
- gouvernance de déploiement
- quotas et politiques
- conventions de provisioning

Composants :
- K3s control plane
- Traefik
- PaaS custom
- Zero-Trust custom

### 3.2 Data Plane
Responsabilités :
- persistance
- cache
- objet
- logs
- métriques
- sauvegardes

Composants :
- PostgreSQL
- Redis
- stockage objet OVHcloud (ADR-0015)
- Loki
- Prometheus
- Grafana

### 3.3 Workload Plane
Responsabilités :
- exécution applicative
- jobs
- services internes
- workloads IA

Composants :
- K3s workers
- Runner custom
- workloads projet
- Ollama si nécessaire plus tard

## 4. Modèle de tenancy
Unité de tenancy : projet

Chaque projet reçoit :
- namespace dédié
- quotas dédiés
- policies réseau dédiées
- secrets dédiés
- base dédiée ou schéma dédié
- préfixes objet dédiés
- observabilité filtrable

## 5. Niveaux d’isolation
### Niveau 1 — mutualisé logique
- namespace dédié
- quotas dédiés
- DB logique
- secrets dédiés

### Niveau 2 — mutualisé renforcé
- DB dédiée
- policies réseau renforcées
- séparation plus stricte du cache et des accès

### Niveau 3 — dédié fort
- nœud, base ou cluster dédié pour cas critiques

## 6. Stack day 1
- OVHcloud (ADR-0014)
- K3s
- Traefik
- PostgreSQL
- Redis
- stockage objet OVHcloud (ADR-0015)
- Prometheus
- Grafana
- Loki
- Terraform
- PaaS / Runner / Zero-Trust customs

## 7. Stack différée
- service mesh
- tracing distribué complet
- registry privé avancé
- CI/CD auto-hébergée complète
- HA généralisée
- multi-région

## 8. Topologie minimale
- 1 nœud control plane
- 2 nœuds workers
- stockage de backup externalisé

## 9. Topologie standard
- 1 nœud control plane
- 2 nœuds workers
- 1 nœud data
- 1 nœud storage/backup
- réseau privé
- backup externe

## 10. Contrat d’intégration projet
La plateforme fournit :
- runtime
- routage TLS
- data de base
- cache
- stockage objet
- secrets
- observabilité
- backup standard

Le projet doit fournir :
- artefact déployable
- configuration
- besoins ressources
- politique de scaling
- migrations DB
- health checks
- conventions de logs/métriques

Le projet ne doit pas :
- contourner les secrets de plateforme
- déployer sa propre infra transverse sans validation
- écrire hors de son périmètre
