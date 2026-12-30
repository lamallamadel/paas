# ADR-0017 — Une application déclare les services dont elle a besoin

## Statut
Accepté le 2026-12-30.

## Contexte
Une application qui utilise une base ne le disait nulle part : on le découvrait quand elle
plantait. Le rattachement imposait des noms comme `DATABASE_URL`, ignorait les applications
écrites dans le contrat de leur projet, et un secret absent ne bloquait pas le déploiement.

## Décision
- `requires` déclare un service et associe chaque nom attendu par l’application à une valeur.
- Un besoin déclaré vaut rattachement dès que le projet possède le service.
- Le déploiement est refusé quand un service ou une valeur manque.
- La détection, par les noms des variables et les erreurs des logs, ne fait que proposer.
- Les règles sont dans `infra/scripts/platform/service_requirements.py`, pour tous les outils.

## Conséquences
- Le control plane ne lit toujours pas les mots de passe des projets. Une création simulée lui dit
  si un secret existe, pas ce qu’il contient. S’il manque une clé, Kubernetes ne démarre pas
  l’application et l’échec est affiché.
- Une valeur saisie à la main est écrite en clair dans le contrat : elle ne doit pas être secrète.
- Une application qui ne montre aucun indice doit déclarer son besoin.
