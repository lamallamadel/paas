# ADR-0001 — Plateforme cloud mutualisée self-hosted pour projets multi-tenants

## Statut
Proposé

## Contexte
Le projet a besoin d’une plateforme mutualisée self-hosted pour héberger plusieurs projets sur une base commune, sans répliquer à chaque fois la pile transverse. La cible est une plateforme exploitable, portable, observable, sécurisée et progressive.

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
- Data de base : PostgreSQL
- Cache : Redis
- Objet : MinIO
- Observabilité : Prometheus, Grafana, Loki
- Réseau privé : WireGuard
- Automatisation infra : Terraform
- Intégration explicite : PaaS custom, Runner custom, Zero-Trust custom

## Décision d’adoption
La plateforme ne sera pas déployée comme stack complète dès le départ.
Le choix est une montée progressive :

1. fondation exploitable
2. standardisation
3. durcissement
4. optimisation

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

## Non-objectifs
- ne pas construire un cloud public généraliste
- ne pas imposer une HA complète day 1
- ne pas imposer service mesh, tracing complet, registry privé avancé ou CI/CD auto-hébergée complète dès le départ
