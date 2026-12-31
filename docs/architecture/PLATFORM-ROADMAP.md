# Feuille de route

Ce qui existe est dans [PLATFORM-STATE.md](./PLATFORM-STATE.md). Ce document ne décrit que la suite.
Les anciennes phases A à C sont terminées ; ce qu’il restait des phases D et E est repris ici.

| Étape | Contenu | Terminée quand |
|---|---|---|
| 1. Vérité | statuts des ADR, état réel, images sans `latest`, champs de contrat sans effet | les documents correspondent au code |
| 2. Alertes | panne, redémarrages en boucle, disque plein, sauvegarde ratée, certificat | une panne provoquée prévient l’opérateur |
| 3. Connexion | double authentification des administrateurs, blocage des essais répétés, audit conservé | un administrateur sans second facteur est refusé |
| 4. Usage quotidien | pages plus rapides, secrets saisis dans le dashboard, buckets automatiques | une application se configure sans terminal |
| 5. Droits par projet | membres et rôles de chaque projet | un membre ne voit que ses projets |
| 6. Résistance | perte d’un worker, restauration complète du cluster, instances doublées | les deux exercices réussissent |
| 7. CLI | passage par le control plane (ADR-0013) | la CLI n’a plus besoin d’accès au cluster |
| 8. Production | environnement séparé, plusieurs serveurs de contrôle | à décider avec un budget |

L’étape 5 est obligatoire avant d’accueillir des clients.

## Seulement en cas de besoin démontré
Traçage, mise à l’échelle automatique, service mesh, serveur dédié à l’IA, WireGuard, plusieurs régions.
