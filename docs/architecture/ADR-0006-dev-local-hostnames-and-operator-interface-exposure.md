# ADR-0006 — Standardisation des hostnames `*.dev.local` et exposition des interfaces opérateur via la Federal Console

## Statut

Accepté pour dev. Le domaine dépend de l’environnement depuis ADR-0014. Grafana et Headlamp ne sont pas exposés en staging.

## Contexte

Le PaaS contient désormais plusieurs surfaces potentielles :

- surfaces opérateur déjà identifiées :
  - dashboard
  - auth / Keycloak
  - headlamp
  - pilot
  - ghost-registry
  - ghost-deployments
- services internes de plateforme :
  - postgres
  - redis
  - object storage
  - event bus
  - composants d’edge / reverse proxy
  - observabilité

Le besoin n’est pas seulement de nommer les hosts.
Il faut aussi décider **quelles surfaces doivent être exposées**, **sous quelle forme**, et **selon quelle doctrine produit**.

En parallèle, une dérive de nommage est apparue dans les travaux récents :

- `auth.paas.local`
- `dashboard.paas.local`

alors que le standard attendu par l’environnement de développement et par les usages opérateur est :

- `*.dev.local`

Enfin, ADR-0005 a fixé que le dashboard n’est pas une simple app d’admin, mais une **Federal Console**.
La conséquence logique est que les services internes ne doivent pas être exposés de manière brute si une fédération opérateur via la console est possible.

## Problème

Sans décision explicite :

- les hostnames de dev peuvent diverger selon les composants ;
- certains services internes risquent d’être exposés directement sans doctrine claire ;
- le PaaS peut dériver vers une collection d’outils disparates au lieu d’une console fédérale ;
- la gouvernance d’accès, l’expérience utilisateur et la surface d’attaque deviennent incohérentes.

Il faut donc fixer :

1. un **standard unique de nommage dev** ;
2. une **doctrine d’exposition** des surfaces opérateur ;
3. le fait que la cible prioritaire est le **Modèle C — fédération via dashboard**.

## Décision

Nous décidons ce qui suit.

### 1. Le standard unique de hostname en environnement dev est `*.dev.local`

Toutes les surfaces exposées en environnement de développement doivent utiliser le suffixe :

- `dev.local`

Exemples cibles :

- `dashboard.dev.local`
- `auth.dev.local`
- `headlamp.dev.local`
- `pilot.dev.local`
- `ghost-registry.dev.local`
- `ghost-deployments.dev.local`

Les variantes de type :

- `*.paas.local`
- autres suffixes locaux ad hoc

ne doivent plus être introduites pour les surfaces dev du PaaS.

### 2. Les services internes ne doivent pas être exposés brut par défaut

Les composants internes de plateforme :

- postgres
- redis
- object storage
- event bus
- edge / reverse proxy interne
- autres services d’infrastructure

restent **internes cluster par défaut**.

Leur exposition directe via Ingress ne constitue pas la stratégie par défaut.

### 3. La stratégie d’exposition retenue est le Modèle C — fédération via dashboard

La cible produit prioritaire est la suivante :

- la **Federal Console** devient la surface fédérée d’accès aux capacités opérateur ;
- les services internes sont représentés par des **interfaces gouvernées** dans le dashboard ;
- l’opérateur n’interagit pas d’abord avec des endpoints techniques exposés, mais avec une couche de contrôle unifiée.

Autrement dit :

- Postgres n’est pas d’abord exposé comme `postgres.dev.local` ;
- Redis n’est pas d’abord exposé comme `redis.dev.local` ;
- l’edge n’est pas d’abord exposé comme un accès brut à une instance Nginx.

La cible est plutôt :

- module Database dans la console ;
- module Cache dans la console ;
- module Storage dans la console ;
- module Edge / Traffic dans la console ;
- module Observability dans la console.

### 4. Les interfaces spécialisées restent possibles, mais seulement comme exceptions explicites

Une interface dédiée peut être exposée si elle répond à un besoin opérateur réel et justifié.

Exemples possibles :

- `pgadmin.dev.local`
- `redisinsight.dev.local`
- `grafana.dev.local`

Mais ces expositions doivent être traitées comme :

- des exceptions explicites ;
- gouvernées par auth fédérée ;
- soumises à RBAC ;
- documentées repo-first.

### 5. La Federal Console reste l’entrée prioritaire

Même lorsqu’une interface spécialisée existe, la Federal Console reste :

- le point d’entrée principal ;
- la surface de gouvernance ;
- la couche de lecture du réel ;
- la référence UX opérateur.

Les interfaces spécialisées ne doivent pas casser cette hiérarchie.

## Portée

Cet ADR couvre :

- la standardisation des hostnames de dev ;
- la doctrine d’exposition des surfaces opérateur ;
- la stratégie d’accès aux composants internes ;
- la priorité donnée à la fédération via dashboard.

Cet ADR ne couvre pas encore :

- le détail composant par composant des modules dashboard ;
- le design UI de chaque module opérateur ;
- la mise en œuvre runtime complète des interfaces fédérées.

## Conséquences

### Positives

- cohérence de nommage en dev ;
- réduction de la dérive d’exposition ;
- meilleure maîtrise de la surface d’attaque ;
- alignement avec ADR-0005 ;
- trajectoire claire vers une vraie console fédérale.

### Négatives

- certaines expositions rapides de services techniques deviennent non conformes ;
- demande davantage de travail produit dans le dashboard ;
- impose une discipline d’architecture plus forte.

## Alternatives rejetées

### Exposer tous les composants internes en `*.dev.local`

Rejeté car :

- trop brut ;
- peu gouverné ;
- contraire à la logique de console fédérale ;
- augmente inutilement la surface exposée.

### Garder plusieurs conventions de hostnames locales

Rejeté car :

- crée une dette de configuration ;
- complique l’onboarding ;
- fragilise la lisibilité du système.

### Multiplier les outils spécialisés comme stratégie principale

Rejeté car :

- fragmente l’expérience ;
- affaiblit la Federal Console ;
- déplace la gouvernance hors du control plane principal.

## Invariants

- le suffixe dev de référence est `*.dev.local` ;
- la Federal Console reste l’entrée opérateur principale ;
- les services internes restent internes par défaut ;
- toute exposition supplémentaire doit être explicitement justifiée ;
- auth fédérée et RBAC restent obligatoires pour les surfaces exposées.
- aucune surface exposée en `*.dev.local` ne doit être accessible sans authentification Keycloak.
- toute exposition doit passer par un contrôle explicite (identity + RBAC + audit).



## Matrice actuelle (dev)

| Composant           | Type        | Exposition          | Host cible              | Stratégie |
|--------------------|------------|---------------------|-------------------------|-----------|
| dashboard          | opérateur   | exposé              | dashboard.dev.local     | console fédérale |
| auth (Keycloak)    | opérateur   | exposé              | auth.dev.local          | identité fédérée |
| headlamp           | opérateur   | exposé              | headlamp.dev.local      | infra UI |
| pilot              | opérateur   | exposé              | pilot.dev.local         | contrôle |
| ghost-registry     | opérateur   | exposé              | ghost-registry.dev.local| registry |
| ghost-deployments  | opérateur   | exposé              | ghost-deployments.dev.local | deploy |

| postgres           | interne     | non exposé          | —                       | module Database (dashboard) |
| redis              | interne     | non exposé          | —                       | module Cache (dashboard) |
| object storage     | interne     | non exposé          | —                       | module Storage (dashboard) |
| event bus          | interne     | non exposé          | —                       | module Events |
| edge (nginx/traefik)| interne    | non exposé          | —                       | module Edge |


## Plan d’implémentation

### Phase 1 — Alignement des hostnames

- remplacer les références `auth.paas.local` par `auth.dev.local`
- remplacer les références `dashboard.paas.local` par `dashboard.dev.local`
- vérifier les secrets, docs et contrats Keycloak
- vérifier les manifests d’ingress

### Phase 2 — Inventaire des surfaces

- lister les surfaces actuellement exposées
- lister les services internes non exposés
- lister les interfaces spécialisées déjà présentes ou envisagées

### Phase 3 — Matrice d’exposition opérateur

Pour chaque composant :

- composant
- interne / exposé
- interface cible
- host éventuel
- auth
- RBAC
- justification

### Phase 4 — Fédérations dashboard

- définir les premiers modules fédérés :
  - Database
  - Cache
  - Storage
  - Edge / Traffic
  - Observability

### Phase 5 — Exceptions explicites

- décider quelles interfaces spécialisées restent nécessaires
- les documenter comme exceptions gouvernées

## État cible

À terme :

- tous les hosts dev exposés suivent `*.dev.local`
- la Federal Console devient la surface opérateur de référence
- les composants internes sont opérés via interfaces fédérées
- les expositions spécialisées deviennent rares, explicites et gouvernées

## Références

- `docs/architecture/ADR-0003-federal-identity-keycloak.md`
- `docs/architecture/ADR-0004-platform-rbac-and-action-governance.md`
- `docs/architecture/ADR-0005-console-ux-dashboard.md`
- `docs/architecture/auth/KEYCLOAK-CONTRACT.md`
