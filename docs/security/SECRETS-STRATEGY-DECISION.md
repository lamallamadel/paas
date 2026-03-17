# Secrets Strategy Decision

## Purpose
Ce document fixe la stratégie actuelle de gestion des secrets pour le repo, sans prétendre qu’une solution industrialisée complète est déjà en place.

## Current decision
À ce stade, la stratégie retenue est une stratégie transitoire et explicite :

- les secrets applicatifs ne doivent pas être versionnés dans le repo
- les noms de `Secret` attendus par les workloads restent stables
- les valeurs réelles doivent être provisionnées hors repo
- un runbook dev de provisioning manuel existe
- la stratégie industrialisée cible reste à choisir et matérialiser plus tard

## What is allowed
Autorisé dans le repo :

- structure du `Secret`
- clés attendues
- placeholders explicites
- documentation des dépendances sensibles

## What is forbidden
Interdit dans le repo :

- vraies clés API
- vrais tokens
- vrais mots de passe
- secrets opérables en production
- kubeconfig réels
- états locaux Terraform

## Reading rule
La présence d’un manifest `Secret` dans le repo signifie uniquement :

- qu’un workload attend une configuration sensible
- que le shape de cette dépendance est documenté

Elle ne signifie pas :

- que le repo contient les vraies valeurs
- que la rotation des secrets est gérée
- qu’une stratégie prod est déjà résolue

## Current operational model
### Dev / transition
- secrets provisionnés hors repo
- vraies valeurs injectées hors repo
- dépendances sensibles documentées dans `EXTERNAL-PREREQUISITES.md`
- provisioning manuel dev documenté dans `docs/operations/SECRETS-PROVISIONING-DEV.md`

### Future target
Une stratégie plus robuste devra être choisie plus tard, par exemple :
- sealed secrets
- external secrets operator
- injection pipeline
- runbook strict avec provisioning manuel contrôlé

## Governance consequence
Tant que cette stratégie cible n’est pas matérialisée :
- la gouvernance des secrets reste `partial`
- aucun projet ne doit être présenté comme “production-ready” sur la seule base de manifests `Secret` versionnés
