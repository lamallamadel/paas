# K3s Projects Inventory

Ce répertoire contient les projets onboardés sur la plateforme K3s, ainsi que le template officiel d’onboarding.

## Règle de lecture
Un dossier présent localement ne signifie pas automatiquement qu’un projet fait partie du repo versionné.
La référence de vérité reste ce qui est réellement tracké par git et matérialisé par des manifests.

Il faut distinguer :

- template officiel
- projet réellement matérialisé dans le repo
- artefact local non versionné

## Inventaire versionné de référence

### `_template`
Statut : template
Usage :
- base de création pour un nouveau projet
- contrat minimal de structure

### `project-pilot`
Statut : implémenté
Rôle :
- projet pilote de validation du pattern d’onboarding

### `project-ghost-registry`
Statut : implémenté
Rôle :
- workload registry du domaine ghost

### `project-ghost-deployments`
Statut : implémenté
Rôle :
- workload deployments du domaine ghost

## Cas à ne pas surinterpréter

### `ghost-gateway`
Statut repo : non matérialisé dans ce repo
Observation :
- un dossier local vide peut exister dans certains environnements de travail
- aucun manifest versionné de référence n’est présent ici à ce stade

Conséquence :
- ne pas le considérer comme workload onboardé
- ne pas l’ajouter aux matrices d’état tant qu’il n’existe pas réellement dans le repo versionné

## Contrat cible pour tout nouveau projet
Chaque projet doit converger vers :

- namespace.yaml
- quotas.yaml
- limits.yaml
- networkpolicy.yaml
- deployment.yaml
- service.yaml
- ingress.yaml si exposition externe

## Gouvernance
Avant de considérer un projet comme "implemented", il faut au minimum :

- manifests principaux présents
- namespace dédié
- policies réseau présentes
- service/deployment présents
- conventions d’exposition respectées

## Prérequis externes par projet
Si un projet dépend de ressources non créées dans son propre dossier, il doit exposer un fichier :

- `EXTERNAL-PREREQUISITES.md`

Exemples :
- imagePullSecrets
- secrets applicatifs
- dépendances DB/Redis/MinIO
- CRDs ou controllers supposés déjà présents

En l’absence de ce fichier, le projet ne doit pas être considéré comme entièrement autonome.
