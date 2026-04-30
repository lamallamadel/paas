# K3s Projects Inventory

Ce répertoire contient les projets onboardés sur la plateforme K3s, ainsi que le template officiel d’onboarding.

## Règle de lecture
Un dossier présent localement ne signifie pas automatiquement qu’un projet fait partie du repo versionné.
La référence de vérité reste ce qui est réellement tracké par git et matérialisé par des manifests.

Il faut distinguer :

- template officiel
- projet réellement matérialisé dans le repo
- profil applicatif
- profil edge / gateway

## Inventaire versionné de référence

### `_template`
Statut : template
Usage :
- base de création pour un nouveau projet applicatif
- contrat minimal de structure

### `platform-shared`
Statut : implémenté
Profil : shared
Rôle :
- namespace mutualisé pour les services communs de plateforme
- héberge `redis`, `postgres`, `object-storage`, `auth service`, `event bus`

Observation :
- foundation namespace/quota/limits/networkpolicy matérialisée
- workloads shared matérialisés et validés sur le cluster dev
- smoke dédié disponible :
  `infra/scripts/smoke/platform-shared.sh`


### `platform-observability`
Statut : implémenté
Profil : shared
Rôle :
- namespace mutualisé pour la couche d'observabilité
- héberge `Prometheus`, `Grafana`, `Loki`, `Promtail`

Observation :
- foundation namespace/quota/limits/networkpolicy matérialisée
- workloads matérialisés : Prometheus (deployment/pvc/service/configmap), Grafana (deployment/pvc/service/configmap/secret), Loki (deployment/pvc/service/configmap/networkpolicy), Promtail (daemonset/configmap/rbac/networkpolicies)

### `platform-dashboard`
Statut : implémenté
Profil : app
Rôle :
- console web d'administration de la plateforme
- déploie dashboard web + control-plane + operations-worker

Observation :
- manifests complets matérialisés : dashboard web, control-plane, operations-worker
- dashboard web découplé du runtime `/platform`
- dashboard web appelle le control-plane via API HTTP
- RBAC base complète : reader + deployer
- runtime packaging réservé au control-plane et à l'operations-worker via `sync-runtime-assets.sh` + configMapGenerator
- smoke UI dédié :
  `infra/scripts/ci/check-platform-dashboard-ui.sh`

### `project-pilot`
Statut : implémenté
Profil : app
Rôle :
- projet pilote de validation du pattern d’onboarding

Observation :
- pas de prérequis externe manuel spécifique confirmé à ce stade
- reste soumis aux prérequis généraux du cluster

### `project-ghost-registry`
Statut : implémenté
Profil : app
Rôle :
- workload registry du domaine ghost

### `project-ghost-deployments`
Statut : implémenté
Profil : app
Rôle :
- workload deployments du domaine ghost

Observation :
- smoke API dédié disponible :
  `infra/scripts/ci/check-ghost-deployments-api.sh`

### `ghost-gateway`
Statut : implémenté
Profil : gateway
Rôle :
- bundle edge / routage / middlewares Traefik du domaine ghost

Observation :
- ne suit pas le profil d’un projet applicatif complet
- n’a pas vocation à embarquer Deployment + Service si sa responsabilité est seulement middleware / edge routing

## Contrat cible pour un projet applicatif
Chaque projet applicatif doit converger vers :

- namespace.yaml
- quotas.yaml
- limits.yaml
- networkpolicy*.yaml
- deployment.yaml
- service.yaml
- ingress.yaml si exposition externe

## Contrat cible pour un projet gateway
Un projet gateway doit au minimum matérialiser :

- namespace.yaml
- kustomization.yaml
- middlewares.yaml
- EXTERNAL-PREREQUISITES.md

## Gouvernance
Avant de considérer un projet comme "implemented", il faut au minimum :

### Profil app
- manifests principaux présents
- namespace dédié
- service/deployment présents
- conventions d’exposition respectées

### Profil gateway
- namespace présent
- kustomization présent
- manifests Traefik présents
- dépendances Traefik / CRD documentées

## Prérequis externes par projet
Si un projet dépend de ressources non créées dans son propre dossier, il doit exposer un fichier :

- `EXTERNAL-PREREQUISITES.md`

Exemples :
- imagePullSecrets
- secrets applicatifs
- dépendances DB/Redis/MinIO
- CRDs ou controllers supposés déjà présents

En l’absence de ce fichier, le projet ne doit pas être considéré comme entièrement autonome.


## Validation et exploitation dev
- la validation standard passe par :
  `bash infra/scripts/deploy/validate-project.sh <project-name>`
- la validation globale passe par :
  `bash infra/scripts/deploy/validate-all-projects.sh`
- certains projets peuvent ajouter un smoke dédié post-validation
- `project-ghost-registry` ajoute :
  - `infra/scripts/ci/check-ghost-registry-api.sh`
  - `infra/scripts/deploy/run-ghost-registry-seed.sh`
- le seed dev ghost-registry reste ad hoc et hors kustomize de base tant qu’il n’est pas explicitement idempotent
