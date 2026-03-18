# Bootstrap Checklist

## Règle de lecture
Cette checklist suit la fondation réellement visible dans le repo.
Elle doit distinguer :
- [x] ce qui est déjà en place
- [~] ce qui est partiellement en place
- [ ] ce qui reste à construire

## Architecture
- [x] ADR-0001 rédigé
- [x] blueprint présent
- [x] invariants présents
- [x] roadmap présente
- [x] statuts documentaires harmonisés partout

## Infra repo
- [x] arborescence terraform créée
- [x] arborescence k3s créée
- [x] scripts utilitaires présents
- [x] premiers manifests projets présents
- [x] root runbook détaillé par environnement
- [x] CI de validation Terraform / YAML / K8s

## Fondation dev
- [x] point d’entrée Terraform dev présent
- [x] réseau Hetzner dev défini
- [x] serveurs dev définis
- [x] conventions d’exposition documentées
- [x] onboarding projet documenté
- [x] bootstrap cluster bout en bout reproductible depuis repo
- [x] apply/validate post-bootstrap durcis avec préflight render, échec agrégé et smoke projet ciblé
- [x] secrets industrialisés hors repo
- [x] inventaire des dépendances externes documenté proprement

## Workloads
- [x] projet pilote d’onboarding présent
- [x] ghost-registry présent
- [x] ghost-deployments présent
- [x] validation explicite des prérequis externes par projet
- [x] socle namespace partagé `platform-shared` matérialisé
- [x] matrice implemented vs planned par composant partagé

## Shared services plateforme
- [x] PostgreSQL
- [x] Redis
- [x] MinIO
- [x] Prometheus / Grafana
- [x] Loki
- [x] backup / restore opérés
- [x] stratégie secrets outillée
- [x] politiques de restauration testées

## Prochaine étape recommandée
- [x] figer la matrice “implemented / partial / planned”
- [x] documenter les prérequis externes manuels encore nécessaires
- [x] choisir la première brique shared service à matérialiser
- [x] brancher la validation repo minimale en CI
- [x] fiabiliser les scripts d'apply multi-projets pour remonter les échecs

## Stabilisation runtime dev
- [ ] probes Kubernetes (readiness / liveness)
- [ ] convergence des ressources pods standardisées (requests / limits)
- [ ] extension du securityContext minimal non-root
- [x] template runtime applicatif partagé de base matérialisé
- [ ] alerting minimal pods / restart loop
- [ ] détection dérive secrets Infisical -> cluster
- [ ] rollback simplifié déploiement
- [ ] policy images sans `latest`
- [ ] vérification santé nodes
