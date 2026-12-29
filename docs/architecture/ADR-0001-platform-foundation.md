# ADR-0001 — Plateforme cloud mutualisée self-hosted pour projets multi-tenants

## Statut
Accepté pour la fondation dev. Le choix du fournisseur est remplacé par ADR-0014 (OVHcloud).

## Contexte
Le projet a besoin d’une plateforme mutualisée self-hosted pour héberger plusieurs projets sur une base commune, sans répliquer à chaque fois la pile transverse.

Le repo reflète aujourd’hui une fondation de plateforme déjà amorcée sur Hetzner + K3s, avec onboarding de premiers workloads et conventions d’exploitation.
En revanche, la cible complète décrite dans les documents d’architecture n’est pas encore entièrement matérialisée dans l’arborescence.

Il faut donc distinguer explicitement :
- la décision d’architecture retenue
- la fondation effectivement engagée
- les composants encore planifiés

## Décision
Nous retenons une plateforme :

- self-hosted
- mutualisée
- isolée par projet
- programmable par IaC
- exploitable par paliers

La structure d’architecture est organisée en trois plans :

- control plane
- data plane
- workload plane

## Choix structurants
- Provider de référence : Hetzner
- Orchestrateur standard : K3s
- Entrée réseau : Traefik
- Data de base cible : PostgreSQL
- Cache cible : Redis
- Objet cible : MinIO
- Observabilité cible : Prometheus, Grafana, Loki
- Réseau privé cible : WireGuard
- Automatisation infra : Terraform
- Intégration explicite cible : PaaS custom, Runner custom, Zero-Trust custom

## Décision d’adoption
La plateforme ne sera pas déployée comme stack complète dès le départ.
Le choix est une montée progressive :

1. fondation exploitable
2. standardisation
3. durcissement
4. optimisation

## État de matérialisation dans ce repo
### Déjà matérialisé
- base Terraform dev Hetzner
- structure K3s
- onboarding par projet
- isolation par namespace
- quotas et limit ranges
- policies réseau de base
- exposition via Traefik
- composant ops Headlamp
- premiers workloads onboardés

### Cible décidée mais non encore matérialisée complètement ici
- PostgreSQL
- Redis
- MinIO
- Prometheus
- Grafana
- Loki
- WireGuard
- gouvernance des secrets industrialisée
- bootstrap cluster bout en bout
- runner custom
- couche PaaS custom
- Zero-Trust custom

## Conséquences
### Positives
- réduction de duplication infra
- meilleure cohérence d’exploitation
- meilleure souveraineté technique
- meilleure observabilité transverse
- base commune pour plusieurs projets

### Négatives
- besoin d’une discipline de tenancy
- besoin d’un contrat d’intégration explicite
- risque de sur-ingénierie si les composants avancés arrivent trop tôt
- risque de confusion si la documentation cible n’est pas distinguée de l’état réellement implémenté

## Non-objectifs
- ne pas construire un cloud public généraliste
- ne pas imposer une HA complète day 1
- ne pas imposer service mesh, tracing complet, registry privé avancé ou CI/CD auto-hébergée complète dès le départ
