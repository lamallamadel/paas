# Politique de sauvegarde

## Ce qui est sauvegardé

| Donnée | Sauvegarde |
|---|---|
| PostgreSQL de la plateforme : Keycloak, contrats, versions, opérations | toutes les 6 h, `daily/platform/` |
| PostgreSQL dédié d'un projet | toutes les 6 h, `daily/project-<nom>/` |
| Volumes des applications d'un projet (`pvcMounts`) | toutes les 6 h, `daily/project-<nom>.<application>/`, sauf ceux marqués `backup: false` |
| Fichiers des projets (service `s3`) | versions du bucket : un fichier supprimé ou remplacé reste récupérable 30 jours. **Pas de copie ailleurs** |
| État de K3s (etcd) | toutes les 6 h, bucket `…-etcd` ; restauration dans `docs/operations/STAGING.md` |
| Redis, NATS, Prometheus, Loki | non, leurs données sont considérées comme reconstructibles |

Perte maximale acceptée : 6 h, plus la durée de la sauvegarde. Seul PostgreSQL 16 ou antérieur est pris en charge.

## Fonctionnement

1. Un `CronJob` enregistre les comptes et toutes les bases du serveur, avec l'image `infra/images/backup`.
   Pour les volumes, il tourne sous le même compte que l'application, sans l'arrêter : les fichiers sont copiés tels
   quels et les bases SQLite par SQLite lui-même, donc toujours cohérentes. Les fichiers écrits pendant la copie
   peuvent être incomplets.
2. Le résultat est chiffré avec une **clé publique** `age`, puis envoyé. Rien n'est envoyé si un export échoue.
3. Le dimanche, chaque sauvegarde est aussi rangée dans `weekly/<nom>/`.
4. « Infrastructure » affiche la dernière sauvegarde de chaque base et de chaque application, en erreur après 8 h.

## Règles

- **La clé privée n'est jamais dans le cluster.** Elle est gardée à deux endroits, dont un hors ligne. Sans elle, les
  sauvegardes sont illisibles.
- **Pour le staging, le premier endroit est Infisical**, dans le dossier `/recovery`, que rien ne copie dans le cluster.
  La clé qui télécharge les sauvegardes n'y est pas : une fuite d'Infisical seule ne les donne pas. **En production, la
  clé privée reste hors d'Infisical.**
- **La clé S3 du cluster peut seulement ajouter des fichiers** : ni lire, ni lister, ni supprimer.
- **Le bucket est dans une autre région que les serveurs**, avec les versions activées et un verrou de 14 jours.
- **La conservation est faite par le bucket** : `daily/` 14 jours, `weekly/` 56 jours.
- **Une sauvegarde jamais restaurée ne compte pas** : lancer `restore-drill.sh` et `cluster-restore-drill.sh` chaque mois.

## Mise en place (une fois)

Créer la clé sur un poste de confiance :

```bash
docker run --rm ghcr.io/lamallamadel/paas-backup:dev age-keygen > paas-backup.agekey
```

Garder ce fichier aux deux endroits prévus ci-dessus (`PAAS_BACKUP_AGE_KEY` dans `/recovery`). La ligne `# public key: age1…` donne `PLATFORM_BACKUP_AGE_RECIPIENT`.

Terraform crée le bucket et les deux comptes. Droits de l'utilisateur S3 du cluster : il ne doit **pas** être le propriétaire du bucket : OVHcloud donne tous les
droits au propriétaire, quelle que soit la règle.

```json
{"Statement": [{"Sid": "AddBackups", "Effect": "Allow",
  "Action": ["s3:PutObject", "s3:AbortMultipartUpload"], "Resource": ["arn:aws:s3:::<bucket>/*"]}]}
```

Rendre publique l'image `paas-backup` dans les réglages du paquet sur GitHub : les projets n'ont pas d'accès aux
images privées de la plateforme. Elle ne contient aucun secret.

Les valeurs `PLATFORM_BACKUP_*` de `infra/secrets/catalog.staging.yaml` se saisissent dans Infisical. Un projet reçoit
la configuration à son déploiement : après un changement de clé, il faut le redéployer.

## Restaurer

```bash
export KUBECONFIG=<fichier> PAAS_ENV=staging
export BACKUP_S3_ENDPOINT=… BACKUP_S3_REGION=… BACKUP_S3_BUCKET=…
export BACKUP_READ_ACCESS_KEY_ID=… BACKUP_READ_SECRET_ACCESS_KEY=…   # terraform output -json backup_reader, sur le poste seulement

bash infra/scripts/backup/restore.sh acme --list
bash infra/scripts/backup/restore.sh acme --key paas-backup.agekey              # base vide
bash infra/scripts/backup/restore.sh acme --key paas-backup.agekey --replace    # base existante
```

`platform` à la place du projet restaure la base de la plateforme : le dashboard et la connexion sont coupés un
instant. Redémarrer ensuite Keycloak et le control plane.

- La base est restaurée à côté de l'actuelle, puis prend son nom. L'ancienne reste dans le serveur sous le nom
  `before_<date>_<numéro>` : la supprimer une fois la restauration vérifiée.
- Les comptes existants gardent leur mot de passe actuel.

Pour les volumes d'une application, ajouter `--app` :

```bash
bash infra/scripts/backup/restore.sh aether --app aether-server --key paas-backup.agekey --replace
```

L'application est arrêtée pendant la restauration, puis relancée. Les anciens fichiers restent dans le volume, sous
`.before_<date>` : les supprimer une fois la restauration vérifiée, car ils occupent de la place.

Vérifier une sauvegarde sans cluster, chaque mois :

```bash
bash infra/scripts/backup/restore-drill.sh platform --key paas-backup.agekey
bash infra/scripts/backup/restore-drill.sh project-aether.aether-server --key paas-backup.agekey   # volumes
```

## Risque restant

Serveurs et sauvegardes dépendent du même compte OVHcloud. Garder une copie mensuelle chez un autre fournisseur.
