# ADR-0014 — OVHcloud et séparation des environnements

## Statut
Accepté le 2026-12-29. Remplace le choix de fournisseur d’ADR-0001 (Hetzner).

## Contexte
Le compte Hetzner et ses serveurs n’existent plus. Leurs adresses publiques peuvent
appartenir à d’autres clients, alors que des scripts et des postes les utilisaient encore
par défaut. Les données de cet ancien cluster sont considérées comme perdues.

## Décision
| Environnement | Hébergement | Domaine |
|---|---|---|
| dev | cluster K3s local, dans Docker | `*.dev.local` |
| staging | K3s sur des serveurs OVHcloud | `*.paas.vercite.ai` |

- K3s et Traefik restent le socle : l’architecture ne change pas.
- Les sauvegardes chiffrées vont dans le stockage objet OVHcloud, dans une autre région que les serveurs.
- **Aucune commande ne choisit un cluster à la place de l’opérateur.** Il est donné en argument
  ou par `KUBECONFIG`. La configuration personnelle de `kubectl` n’est jamais utilisée en silence.
- L’inventaire SSH est toujours donné explicitement aux scripts de bootstrap.
- Les secrets de l’ancien cluster ne sont pas réutilisés.

## Conséquences
- `infra/scripts/ci/test_cluster_selection.py` vérifie ces règles en CI, sans accès réseau.
- Le dépôt ne contient plus de Terraform jusqu’à l’arrivée du staging.
