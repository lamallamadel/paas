# Aether sur le staging

Contrat : `infra/platform-contract/staging/aether.project.yaml`. Sept applications, dont seule `aether-ui` est publique, sur
`https://aether.paas.vercite.ai`. Prérequis : le staging de `STAGING.md`, sauvegardes comprises.

## 1. Images

Le contrat fixe chaque image par son empreinte. Après un changement dans un service, lancer le workflow `images`
d'`aether-cloud` (`docs/base-images.md` dans ce dépôt), puis reporter dans le contrat les empreintes données par son
résumé : `ghcr.io/lamallamadel/aether-server@sha256:…`.

Ces images sont privées : le jeton de `PLATFORM_REGISTRY_PULL_CONFIG` (`STAGING.md`) doit pouvoir les lire.

## 2. Connexion GitHub

Créer une application OAuth sur GitHub, avec l'adresse de retour
`https://aether.paas.vercite.ai/api/auth/github/callback`.

## 3. Secrets

À saisir dans Infisical, environnement `staging`, jamais ailleurs :

| Nom | Valeur |
|---|---|
| `AETHER_ALLOWED_LOGINS` | identifiants GitHub autorisés, séparés par des virgules. Vide : personne n'entre |
| `AETHER_SERVICE_TOKEN` | `openssl rand -hex 32` |
| `AETHER_TOKEN_KEY` | `openssl rand -base64 32`. **À garder aussi hors du cluster** : il protège des données sauvegardées |
| `AETHER_GITHUB_CLIENT_ID`, `AETHER_GITHUB_CLIENT_SECRET` | application OAuth de l'étape 2 |
| `AETHER_API_KEYS` | comptes de la passerelle `/v1`, en JSON sur une ligne (`README.md` d'`aether-api`) ; `[]` pour n'en ouvrir aucun |
| `CEREBRAS_API_KEY` | fournisseur d'IA choisi par `LLM_PROVIDER` dans le contrat ; ajouter les autres de la même façon |

```bash
export KUBECONFIG=$PWD/.kube/paas-staging.yaml PAAS_ENV=staging
kubectl create namespace project-aether
bash infra/scripts/secrets/sync-infisical-secret.sh project-aether aether-server-secret \
  AETHER_ALLOWED_LOGINS=AETHER_ALLOWED_LOGINS AETHER_SERVICE_TOKEN=AETHER_SERVICE_TOKEN AETHER_TOKEN_KEY=AETHER_TOKEN_KEY \
  AETHER_GITHUB_CLIENT_ID=AETHER_GITHUB_CLIENT_ID AETHER_GITHUB_CLIENT_SECRET=AETHER_GITHUB_CLIENT_SECRET \
  CEREBRAS_API_KEY=CEREBRAS_API_KEY
bash infra/scripts/secrets/sync-infisical-secret.sh project-aether aether-api-secret \
  AETHER_SERVICE_TOKEN=AETHER_SERVICE_TOKEN AETHER_API_KEYS=AETHER_API_KEYS
```

Un secret modifié n'est lu qu'au redémarrage des applications concernées.

## 4. Déployer

```bash
kubectl -n platform-dashboard exec -i deployment/paas-control-plane -c paas-control-plane -- \
  python3 /platform/control-plane/scripts/import-project.py < infra/platform-contract/staging/aether.project.yaml
```

Le projet `aether` apparaît alors dans le dashboard : le déployer depuis sa page. Relancer la même commande après chaque
modification du contrat.

## 5. Vérifier

- Sans connexion, `/api` et `/ws` répondent 401 ; un compte absent de `AETHER_ALLOWED_LOGINS` est refusé.
- Une mission se lance, s'affiche en direct et compile.
- Après un redémarrage d'`aether-server`, les conversations sont toujours là.
- Le lendemain, « Infrastructure » affiche une sauvegarde pour les quatre applications qui ont un volume.
- `restore-drill.sh project-aether.aether-server` réussit (`docs/data/BACKUP-POLICY.md`).

## Limites

- **Une seule copie** des applications qui ont un volume : un déploiement les coupe un court instant.
- **Pas de retour arrière dans le dashboard** : ces applications sont décrites dans le projet. Remettre l'ancienne
  empreinte dans le contrat, l'importer et redéployer.
- **`aether-mind` n'a pas d'accès à Internet** : il se passe donc de fournisseur d'IA. Pour l'activer, ajouter
  `internetAccess: true` et un `secretName`.
- **`aether-server` peut joindre tout Internet** en HTTPS : Kubernetes ne sait pas limiter l'accès à un nom d'hôte.
- La sauvegarde a besoin, sur le serveur, d'environ deux fois la place des volumes, le temps de la nuit.
