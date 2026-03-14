# Ghost Deployments — fiche de migration stricte

## Source analysée
- compose: `/home/lamallam/work/ghost/deployments/docker-compose.yml`
- caddy: `/home/lamallam/work/ghost/deployments/caddy/Caddyfile`
- dockerfile: `/home/lamallam/work/ghost/deployments/Dockerfile`
- k8s draft source: `/home/lamallam/work/ghost/deployments/kubernetes.yaml`
- backend:
  - `/home/lamallam/work/ghost/core/marketplace-backend/server.js`
  - `/home/lamallam/work/ghost/core/marketplace-backend/cli.js`
  - `/home/lamallam/work/ghost/core/marketplace-backend/storage.js`

## Cible fonctionnelle réelle
Workload applicatif unique exposant une API HTTP sur port 3000 avec endpoint santé:
- `GET /api/health`

## Services compose observés
1. `caddy`
   - rôle: reverse proxy + TLS
   - en K3s: à remplacer par Ingress Traefik
   - non nécessaire comme workload dédié

2. `marketplace-api`
   - rôle: API Node.js
   - dépendances runtime observées:
     - SQLite local
     - répertoire local d'uploads
   - port conteneur: `3000`

3. `minio`
   - rôle compose: stockage S3-compatible
   - mais non branché dans le runtime principal observé

4. `minio-init`
   - rôle compose: bootstrap bucket
   - inutile si MinIO non retenu dans la migration immédiate

## Constats bloquants importants
1. `cli.js` ignore les variables d'environnement `PORT`, `DB_PATH`, `UPLOAD_DIR`
   - il ne lit que les arguments CLI `--port` et `--db`
   - conséquence:
     - `DB_PATH=/data/marketplace.db` du compose n'est pas pris en compte
     - `UPLOAD_DIR=/data/uploads` du compose n'est pas pris en compte
     - le runtime part par défaut sur:
       - port `3000`
       - db `./registry.db` dans `/app`
       - uploads `./uploads` dans `/app`

2. `server.js` publie et sert les artefacts depuis le filesystem local
   - publish: écrit dans `this.uploadDir`
   - download: lit `extension.filePath` depuis le filesystem local
   - conséquence:
     - le runtime principal n'utilise pas `storage.js` ni S3/MinIO pour publish/download
     - MinIO/AWS S3 ne sont pas requis pour la migration K3s actuelle

3. le `kubernetes.yaml` source n'est pas compatible avec l'architecture PaaS courante
   - namespace différent
   - ingressClass `nginx` alors que le cluster courant utilise `traefik`
   - cert-manager non établi dans le périmètre courant
   - HPA + 3 replicas incompatibles avec SQLite local + fichiers locaux partagés non conçus pour multi-replica
   - `storageClassName: standard` non aligné avec le socle K3s local-path actuel
   - donc ce fichier ne doit pas être repris tel quel

## Décision de migration stricte recommandée
### Phase 1
Migrer uniquement `marketplace-api` sur K3s, sans Caddy, sans MinIO, sans HPA, en replica unique.

### Architecture cible phase 1
- namespace dédié: `project-ghost-deployments`
- deployment:
  - `replicas: 1`
  - stratégie `Recreate`
- service ClusterIP
- ingress Traefik
- 2 PVC:
  - un PVC pour la base SQLite
  - un PVC pour les uploads
- network policies identiques au pattern PaaS actuel
- probes HTTP sur `/api/health`

## Précondition technique avant manifests
Le conteneur doit être lancé avec des arguments CLI explicites:
- `node cli.js --port 3000 --db /data/marketplace.db`

Et il faut aussi forcer:
- `UPLOAD_DIR=/data/uploads`

## Volumes cibles
1. données SQLite
- mount: `/data`
- fichier DB attendu: `/data/marketplace.db`

2. uploads
- mount: `/app/uploads`

## Variables à conserver en phase 1
- `NODE_ENV=staging` ou `production` selon politique PaaS retenue
- `PORT=3000` facultatif si argument CLI déjà forcé
- `UPLOAD_DIR=/data/uploads` inutile si le code reste sur `/app/uploads`
- mieux: monter le volume uploads sur `/app/uploads` pour coller au runtime actuel

## Choix strict retenu pour éviter patch code immédiat
- DB:
  - passer l'argument CLI `--db /data/marketplace.db`
- uploads:
  - monter le PVC directement sur `/app/uploads`
- ainsi:
  - pas de patch applicatif requis maintenant
  - on reste compatible avec le runtime réellement observé

## Cible K8s finale phase 1
- Deployment single replica
- command:
  - `node`
  - `cli.js`
  - `--port`
  - `3000`
  - `--db`
  - `/data/marketplace.db`
- volume mounts:
  - `/data`
  - `/app/uploads`
- ingress Traefik vers host dédié
- pas de MinIO
- pas de secrets S3
- pas de HPA
- pas de TLS/cert-manager dans ce jalon, sauf si déjà standardisé ailleurs dans le repo

## Point d'arrêt validé
La migration exploitable à produire ensuite doit viser:
- **project-ghost-deployments**
- **single replica**
- **SQLite + uploads persistés**
- **Traefik ingress**
- **sans MinIO**
- **sans HPA**
