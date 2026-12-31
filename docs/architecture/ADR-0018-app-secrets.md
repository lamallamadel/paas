# ADR-0018 : secrets des applications saisis dans le dashboard

- Statut : appliqué
- Date : 2026-12-31
- Complète : [ADR-0008](./ADR-0008-auth-hostname-contract-and-infisical-secret-authority.md)

## Contexte
Donner un secret à une application demandait un terminal, Infisical et un accès au cluster.

## Décision
- Infisical reste la source des secrets **de la plateforme**. Ceux qu’on saisit dans le dashboard vont **directement dans le cluster**, dans le Secret `paas-app-secrets` du projet. Le control plane n’a donc besoin d’aucun jeton Infisical.
- Chaque valeur a sa propre clé, `<application>.<variable>.<date>`, et le contrat dit laquelle est utilisée. Une nouvelle valeur est une nouvelle version : un déploiement l’applique, un retour arrière l’annule.
- La valeur n’est jamais renvoyée, ni écrite dans le contrat, une opération, un journal ou l’audit.
- Une application ne peut utiliser que ses propres valeurs, et seulement comme variables.
- Après un déploiement, les valeurs qu’aucune version gardée n’utilise sont effacées. Une variable supprimée perd toutes les siennes.

## Conséquences
- Les comptes du control plane et du worker peuvent lire et modifier ce Secret, et lui seul parmi ceux des projets (outre ceux déjà prévus pour les images et les sauvegardes). Kubernetes ne sait pas limiter une **création** à un nom : le control plane peut donc créer un Secret, mais pas remplacer un Secret existant.
- Le projet doit avoir été déployé une fois.
- Ces valeurs ne sont pas dans Infisical : elles sont dans la sauvegarde de l’état du cluster, dont la restauration n’a jamais été essayée. Garder une copie de celles qu’on ne peut pas recréer.
- Un retour arrière vers une version qui utilisait une variable supprimée échoue, avec sa cause.
