# ADR-0020 : Mesures publiées par les applications

- Statut : acceptée
- Date : 2026-12-31

## Contexte

La plateforme mesure les conteneurs de l’extérieur : CPU et mémoire. Elle ignore les requêtes, les erreurs ou les
temps de réponse, que seule l’application connaît.

## Décision

- L’application déclare dans son contrat où lire ses mesures, et lesquelles montrer (`metrics`).
- À chaque déploiement réussi, le worker écrit la configuration de cette application dans la ConfigMap
  `prometheus-apps`. Prometheus la recharge seul. Un contrat sans `metrics` la retire.
- Le control plane pose les questions à Prometheus à partir du contrat : le navigateur n’envoie jamais de requête
  libre. Les droits du projet s’appliquent (ADR-0019).

## Protections

| Risque | Réponse |
|---|---|
| se faire passer pour une autre application ou la plateforme | noms stockés sous `app:`, namespace et nom imposés |
| remplir le disque | liste des mesures gardées, 1000 valeurs par instance, 5 Mo par lecture |
| faire visiter une autre adresse à Prometheus | redirections refusées |
| casser la configuration commune | champs vérifiés avant l’écriture ; sinon, l’ancienne reste active et une alerte part |
| ouvrir le projet | seul Prometheus joint le port déclaré |

## Alternatives écartées

- **Prometheus Operator** : des ressources et des droits en plus, pour le même résultat.
- **Découverte par annotations** : Prometheus devrait lire tous les pods, et leurs variables.

## Conséquences

- Une application qui ne publie rien doit être modifiée pour avoir ses courbes.
- Pas de traçage, ni de question libre dans le dashboard.
