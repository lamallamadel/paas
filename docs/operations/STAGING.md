# Staging sur OVHcloud

Trois serveurs K3s sur `*.paas.vercite.ai`. **Rien de ce document n'a encore été exécuté chez OVHcloud** :
le code est testé hors ligne, et l'installation de K3s, les certificats et les sauvegardes sur des clusters jetables.

## Avant de commencer

| À préparer | Pourquoi |
|---|---|
| Un projet Public Cloud, et ses prix du jour | les serveurs sont facturés dès leur création |
| Clés API OVHcloud (`OVH_*`), avec GET, POST, PUT et DELETE sur `/cloud/project/*`, et fichier `openrc` d'un utilisateur OpenStack (`OS_*`) | Terraform |
| Un bucket privé et versionné, avec ses clés S3 | état de Terraform, qui contient des secrets |
| Une clé SSH | seul moyen d'entrer sur les serveurs, depuis n'importe quelle adresse |
| Une clé `age` (`docs/data/BACKUP-POLICY.md`) et un `K3S_TOKEN` (`openssl rand -hex 32`) | **à garder dans le dossier `/recovery` d'Infisical et hors ligne** : sans eux, aucune restauration |

Vérifier dans la console que la région, le modèle de serveur et l'image de `variables.tf` existent.

## 1. Créer les serveurs et les buckets

```bash
cd infra/terraform/environments/staging
cp terraform.tfvars.example terraform.tfvars      # à remplir, jamais commité
cat > staging.tfbackend <<'TXT'
bucket    = "<bucket de l'état>"
region    = "gra"
endpoints = { s3 = "https://s3.gra.io.cloud.ovh.net" }
TXT
export AWS_ACCESS_KEY_ID=… AWS_SECRET_ACCESS_KEY=…   # clés du bucket de l'état
terraform init -backend-config=staging.tfbackend
terraform plan -out staging.tfplan                   # à relire : il crée des ressources payantes
terraform apply staging.tfplan
```

Puis créer l'enregistrement DNS `*.paas.vercite.ai` vers `terraform output -raw entry_address`.

## 2. Installer K3s

Depuis la racine du dépôt :

```bash
mkdir -p infra/bootstrap
terraform -chdir=infra/terraform/environments/staging output -json cluster > infra/bootstrap/staging.json
export PAAS_ENV=staging K3S_TOKEN=…
bash infra/scripts/bootstrap/install-k3s.sh infra/bootstrap/staging.json
export KUBECONFIG=$PWD/.kube/paas-staging.yaml
```

Le script peut être relancé. Les données sont sur un disque séparé, qu'il ne formate que s'il est vide.

Il fixe aussi les résolveurs DNS des pods : ceux que le réseau privé d'OVHcloud annonce refusent toutes les demandes.
Après un changement de résolveurs, relancer CoreDNS : `kubectl -n kube-system rollout restart deploy/coredns`.

## 3. Saisir les secrets

`terraform output -json infisical` donne les valeurs du stockage, sous leur nom dans Infisical (environnement
`staging`). Les autres noms sont dans `infra/secrets/catalog.staging.yaml`. Tous les secrets sont neufs.

```bash
kubectl apply -f infra/k3s/projects/platform-shared/namespace.yaml -f infra/k3s/projects/platform-dashboard/namespace.yaml -f infra/k3s/projects/platform-builds/namespace.yaml
bash infra/scripts/secrets/sync-all-from-catalog.sh
```

### Réserve de buckets des projets
`files_pool_size` prépare des buckets que la plateforme attribue elle-même (ADR-0015). Une alerte prévient quand il en
reste un. Pour recharger : augmenter ce nombre, sans jamais le réduire, puis `terraform apply`, remplacer
`PLATFORM_FILES_POOL` dans Infisical par la nouvelle valeur de `terraform output -json infisical`, et la copier :
```bash
bash infra/scripts/secrets/sync-infisical-secret.sh platform-dashboard paas-files-pool pool.json=PLATFORM_FILES_POOL
```
La plateforme la voit en une à deux minutes, sans redémarrage.

Pour les constructions d'images, trois jetons GitHub distincts :

| Nom dans Infisical | Droit | Forme |
|---|---|---|
| `PLATFORM_REGISTRY_PUSH_CONFIG` | publier les paquets | `config.json` de Docker |
| `PLATFORM_REGISTRY_PULL_CONFIG` | lire les paquets ; transmis aux projets et au téléchargement des images de base | `config.json` de Docker |
| `PLATFORM_BUILD_GIT_TOKEN` | lire le contenu des dépôts privés | le jeton seul |

Un `config.json` s'écrit `{"auths":{"ghcr.io":{"auth":"…"}}}`, sur une ligne, où `auth` est `utilisateur:jeton`
en base64.

Les secrets des déploiements automatiques sont calculés à partir de `NEXTAUTH_SECRET` : le remplacer les invalide tous,
et chaque application doit alors recevoir un nouveau secret.

Créer aussi `ghcr-pull-secret` dans `platform-shared` et `platform-dashboard` (`SECRETS-PROVISIONING-DEV.md`), avec un jeton limité à
la lecture des paquets.

## 4. Certificats

```bash
bash infra/scripts/bootstrap/install-cert-manager.sh
bash infra/scripts/deploy/apply-project.sh platform-certificates
```

Essayer d'abord le serveur de test de Let's Encrypt, dont les quotas sont larges :

```bash
kubectl apply -f - <<'TXT'
apiVersion: cert-manager.io/v1
kind: Certificate
metadata: {name: essai, namespace: default}
spec:
  secretName: essai-tls
  dnsNames: [essai.paas.vercite.ai]
  issuerRef: {kind: ClusterIssuer, name: letsencrypt-test}
TXT
kubectl wait certificate/essai --for=condition=Ready --timeout=180s
kubectl delete certificate/essai secret/essai-tls
```

## 5. Déployer

D'abord, vérifier que les étiquettes `sha-…` des surcouches `infra/k3s/environments/staging/` désignent la dernière
image construite de chaque composant. Une image n'est reconstruite que si son code change : les étiquettes peuvent différer.

```bash
bash infra/scripts/deploy/apply-project.sh platform-shared       # PostgreSQL, sauvegarde, Keycloak
bash infra/scripts/deploy/apply-project.sh platform-dashboard    # dashboard et control plane
bash infra/scripts/deploy/apply-project.sh platform-observability # mesures et logs du dashboard
kubectl get certificates -A
```

Ensuite, avant d'y mettre de vraies données :
1. lancer les scripts `infra/scripts/ci/check-platform-dashboard-*.sh` ;
2. créer, puis supprimer une application jetable depuis le dashboard ;
3. lancer une sauvegarde et la restaurer ailleurs avec `restore-drill.sh` ;
4. vérifier de l'extérieur que seuls les ports 22, 80 et 443 répondent.

## Pare-feu et accès d'administration

Seuls 22, 80 et 443 sont publics, sur le serveur d'entrée. SSH n'accepte que votre clé, jamais de mot de passe.
L'API de K3s n'est pas publique. Avant d'utiliser `kubectl`, par exemple après un redémarrage de votre poste :

```bash
bash infra/scripts/bootstrap/tunnel.sh infra/bootstrap/staging.json
```

Ces règles existent à deux endroits :
- **dans chaque serveur** (`firewall.sh.tftpl`), dès son premier démarrage et avant SSH. `install-k3s.sh` refuse un
  serveur qui ne les a pas ;
- **dans le réseau d'OVHcloud** (groupes de sécurité), sauf avec `security_groups = false`, nécessaire quand le quota
  du projet est de 0 groupe. Repasser à `true` ne remplace pas les serveurs.

Un changement de ces règles ne touche pas un serveur en marche : le remplacer comme ci-dessous.

## Remplacer un serveur

`terraform apply -replace='openstack_compute_instance_v2.node["worker-1"]'`, puis relancer `install-k3s.sh`. Le
serveur garde ses adresses, son disque et son nom. Sa clé SSH change : `ssh-keygen -R <adresse>` avant de le joindre.

## Restaurer l'état de K3s

K3s envoie un instantané toutes les 6 h dans le bucket `…-etcd`. Il contient les objets Kubernetes, **pas les
données des volumes**. Sur le serveur de contrôle, après y avoir copié le fichier :

```bash
sudo systemctl stop k3s
sudo k3s server --cluster-reset --etcd-s3=false --cluster-reset-restore-path=<fichier>   # K3S_TOKEN d'origine exigé
sudo systemctl start k3s
```

Sans `--etcd-s3=false`, K3s cherche le fichier dans le bucket. Si un worker n'existe plus, le retirer ensuite avec
`kubectl delete node <nom>`.

**À essayer chaque mois**, sans toucher au staging : `cluster-restore-drill.sh` restaure le dernier instantané dans un
K3s local coupé du réseau et sans aucun pod, puis compare les objets et les secrets avec le vrai cluster.

```bash
export K3S_TOKEN=… BACKUP_S3_ENDPOINT=… BACKUP_S3_REGION=… BACKUP_S3_BUCKET=…-etcd   # PLATFORM_ETCD_S3_* d'Infisical
export BACKUP_READ_ACCESS_KEY_ID=… BACKUP_READ_SECRET_ACCESS_KEY=…
KUBECONFIG=.kube/paas-staging.yaml bash infra/scripts/backup/cluster-restore-drill.sh
```

## Reconstruire après la perte d'un serveur et de son disque

1. **Recréer le serveur** et son disque avec Terraform, puis relancer `install-k3s.sh`. Si c'est un worker, passer
   l'étape 2 et retirer l'ancien nœud **avant** l'installation : `kubectl delete node <serveur>`.
2. **Restaurer l'état** (ci-dessus), puis oublier l'ancien mot de passe du nœud, sinon K3s refuse le nouveau serveur du
   même nom : `kubectl -n kube-system delete secret server-1.node-password.k3s`. Ne jamais supprimer le nœud `server-1`
   lui-même : il porte la seule copie de la base de K3s, et la suppression ne finirait pas. Redémarrer enfin K3s sur chaque worker : `sudo systemctl restart k3s-agent`.
3. **Remplacer les volumes perdus** par des volumes vides. Sans `--confirm`, la commande montre seulement ce qui changera :

   ```bash
   python3 infra/scripts/backup/replace-lost-volumes.py server-1
   python3 infra/scripts/backup/replace-lost-volumes.py server-1 --confirm server-1
   ```

4. **Restaurer les données** (`docs/data/BACKUP-POLICY.md`) : la base `platform` d'abord, puis chaque base et chaque
   application listées à l'étape 3. Redis, Prometheus et Loki repartent vides.

Ne pas lancer l'étape 3 si le disque existe encore : le rattacher suffit. `check-server-loss.sh server` et
`check-server-loss.sh worker` rejouent la perte du serveur de contrôle et celle d'un worker sur des serveurs jetables,
à chaque modification des sauvegardes (`server-loss.yml`).

## Limites

- Un seul serveur de contrôle : s'il tombe, le site est coupé jusqu'à son remplacement.
- Un volume reste lié au serveur qui l'a créé.
- Les mesures (15 jours ou 4 Go) et les logs (7 jours) ne sont pas sauvegardés.
- L'alerte de dépense prévient, elle n'arrête rien.
