# ADR-0015 — Stockage objet chez OVHcloud

## Statut
Accepté le 2026-12-29. Remplace MinIO, choisi dans ADR-0001.

## Contexte
L’édition communautaire de MinIO est en fin de vie et son image n’est plus téléchargeable.
Sur un nouveau cluster, ni le stockage partagé ni les instances dédiées ne démarraient.

## Décision
- Les fichiers des projets vont dans l’Object Storage d’OVHcloud, compatible S3.
- Le cluster n’héberge plus de serveur de stockage objet, ni partagé ni dédié.
- Le service `minio` des contrats devient `s3`. Aucun contrat du dépôt ne l’utilisait.
- L’adresse et la région viennent de `infra/environments/<env>.yaml`.
- Chaque projet a son bucket, `<domaine>-<projet>` par défaut, et ses propres clés, limitées
  à ce bucket.

## Conséquences
- Une application rattachée reçoit `S3_ENDPOINT`, `S3_REGION` et `S3_BUCKET`, puis `S3_ACCESS_KEY`
  et `S3_SECRET_KEY` depuis le secret `<projet>-s3-credentials`.
- Terraform prépare une réserve de buckets aux noms neutres, chacun avec ses clés (complété le 2026-12-31). Le worker en
  attribue un au projet qui ajoute le service, et dépose les clés dans son Secret `<projet>-s3-credentials` au premier déploiement.
  Pour changer ces clés, supprimer ce Secret puis redéployer le projet.
  Le cluster n’a donc aucun accès au compte OVHcloud, dont un jeton pourrait ouvrir aussi les sauvegardes.
- Un bucket attribué ne change jamais de projet, même après la suppression du projet : ses fichiers y restent.
- Un contrat qui nomme le bucket d’un autre projet est refusé au déploiement.
- Un bucket au nom choisi reste possible avec `projects_with_files` : son secret se crée alors à la main, avec les
  valeurs de `terraform output -json project_files`.
- Un projet qui utilise ce service peut joindre Internet en HTTPS : une NetworkPolicy ne sait
  pas désigner un nom d’hôte. Le réseau privé et le cluster restent bloqués.
- Le stockage dépend du fournisseur, mais l’API S3 permet d’en changer.
