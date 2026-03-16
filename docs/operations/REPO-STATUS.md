# REPO STATUS

## Nature réelle du repo
Le repo reflète actuellement une fondation de plateforme / cluster / onboarding projets, pas encore un PaaS complet au sens produit.

## Ce qui est effectivement présent
- documentation d’architecture et de gouvernance
- Terraform dev Hetzner
- layout K3s
- Headlamp
- manifests projet pour :
  - `project-pilot`
  - `project-ghost-registry`
  - `project-ghost-deployments`

## Ce qui semble déjà fait
- structure dev Hetzner amorcée
- routage par Traefik
- isolation par namespace
- quotas / limit ranges
- policies réseau explicites
- premiers workloads onboardés

## Ce qui reste à faire
- bootstrap cluster reproductible bout en bout
- shared services plateforme
- observabilité complète
- stratégie de secrets industrialisée
- backups/restores réellement opérés
- CI de validation Terraform / YAML / K8s

## Ce qui doit être corrigé immédiatement
- retirer du suivi git les fichiers locaux / sensibles / state
- garder le repo comme source déclarative durable
- documenter clairement l’écart entre vision cible et état réel

## Règle de lecture
Quand un document décrit une cible future, il ne faut pas le lire comme une preuve d’implémentation déjà effective.
Toujours distinguer :
- vision cible
- base réellement implémentée
- éléments encore planifiés
