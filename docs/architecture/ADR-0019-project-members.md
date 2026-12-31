# ADR-0019 : membres et rôles des projets

- Statut : appliqué
- Date : 2026-12-31
- Complète : [ADR-0004](./ADR-0004-platform-rbac-and-action-governance.md)

## Contexte
Un rôle valait pour tous les projets : un opérateur pouvait agir sur chacun, et un lecteur tout voir.

## Décision
Les droits viennent du compte, ou de la place de la personne dans le projet.

| Rôle dans un projet | Peut |
|---|---|
| Lecteur (`reader`) | voir l’état du projet et de ses applications |
| Développeur (`developer`) | aussi consulter les logs et le diagnostic, déployer, redémarrer, revenir en arrière, créer des applications, gérer les secrets et les services |
| Propriétaire (`owner`) | aussi supprimer, gérer les membres, lire le journal du projet |

| Compte | Partout |
|---|---|
| `platform-admin` | tout |
| `auditor` | tout lire |
| `operator` | créer des projets, dont il devient propriétaire |
| `viewer` | rien |

- **Le control plane décide**, à chaque requête : une modification des membres a un effet immédiat. Le dashboard ne fait que masquer ce qui n’est pas permis.
- Un projet dont on n’est pas membre répond « introuvable ». Les listes, les opérations et le journal sont filtrés.
- **Le namespace d’une application dit à quel projet elle appartient**, car c’est lui qui donne accès aux secrets. Ce que déclare le contrat ne compte pas.
- Un membre est désigné par son identifiant Keycloak, et ajouté par son nom d’utilisateur après une première connexion.
- Un projet garde toujours un propriétaire. Ceux de la plateforme n’ont pas de membre.
- « Infrastructure » et les dépôts GitHub visibles avec le jeton de la plateforme sont réservés : aux administrateurs et auditeurs pour la première, aux administrateurs pour les seconds.
- La première construction d’un dépôt est lancée par un administrateur, car elle utilise les accès GitHub et registre de la plateforme. Changer de dépôt ou de registre redemande cet accord.

## Conséquences
- Les projets créés avant n’ont pas de membre : seuls les administrateurs et les auditeurs les voient, jusqu’à ce qu’on en ajoute.
- Supprimer un projet oublie ses membres. Un nouveau projet du même nom ne montre pas les opérations de l’ancien.
- Les comptes se créent encore dans Keycloak.
- Un développeur connaît les secrets de son projet : le retirer ne les change pas.
- Le Dockerfile d’une application acceptée peut partir de n’importe quelle image privée que lit la plateforme.
