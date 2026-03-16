# External Prerequisites

Ce document liste les dépendances nécessaires au fonctionnement de certains composants du repo mais qui ne sont pas encore totalement matérialisées ou automatisées dans le repo lui-même.

## Règle de lecture
Si un manifest référence une ressource qui n’est ni créée dans le même dossier projet, ni documentée ici, alors l’état du repo est ambigu.
Ce document sert à supprimer cette ambiguïté.

## Prérequis externes actuellement identifiés

### 1. `ghcr-pull-secret`
Usage probable :
- pull d’images privées GitHub Container Registry

Observation :
- certaines workloads peuvent référencer `imagePullSecrets: ghcr-pull-secret`
- ce secret n’est pas créé par les manifests du repo à ce stade

Conséquence :
- le déploiement n’est pas auto-suffisant depuis le repo seul
- une préparation manuelle du namespace ou du cluster peut être requise

Statut :
- prérequis externe manuel
- doit être soit automatisé, soit explicitement provisionné par runbook

## Prérequis externes confirmés vs non confirmés

### Confirmé dans les manifests actuels
- `project-ghost-registry` dépend d’un `imagePullSecret` externe (`ghcr-pull-secret`)

### Non confirmé dans les manifests actuels
- `project-ghost-deployments` ne montre pas de `imagePullSecret` externe dans les manifests versionnés actuellement
- `project-pilot` ne montre pas de prérequis externe manuel spécifique confirmé dans les manifests versionnés actuellement


### Confirmé comme dépendance edge / controller
- `ghost-gateway` dépend de Traefik et des CRDs Middleware compatibles dans le cluster

## Catégories de prérequis à expliciter systématiquement
Tout nouveau projet ou composant doit documenter si besoin :

- image pull secrets
- secrets applicatifs
- dépendances base de données
- dépendances cache
- dépendances objet / storage
- CRDs requises
- controllers déjà supposés installés
- namespaces préexistants
- certificats / DNS / ingress préexistants

## Contrat de gouvernance
Un composant ne doit pas être considéré comme totalement autonome si son déploiement dépend de ressources externes non documentées.

Minimum requis :
- soit le repo crée la dépendance
- soit la dépendance est documentée ici
- soit un runbook dédié la décrit précisément

## Prochaine cible
À terme, cette liste doit diminuer grâce à :
- automatisation
- templating
- runbooks
- standardisation des dépendances partagées
