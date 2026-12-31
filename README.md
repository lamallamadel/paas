# paas

PaaS auto-hébergé sur K3s et Traefik : un contrat YAML décrit une application, la plateforme la déploie,
la surveille et la sauvegarde. dev tourne en local dans Docker, le staging chez OVHcloud.

## Contenu

| Dossier | Rôle |
|---|---|
| `dashboard/` | console web (Next.js, connexion Keycloak) |
| `control-plane/` | API qui contrôle les droits et agit sur le cluster |
| `cli/` | CLI en Go |
| `infra/platform-contract/` | schémas et exemples de contrats |
| `infra/k3s/` | manifests de la plateforme et des projets |
| `infra/terraform/` | serveurs, réseau et stockage OVHcloud |
| `infra/scripts/` | déploiement, sauvegarde, contrôles de CI |

## Lire ensuite

1. [État de la plateforme](docs/architecture/PLATFORM-STATE.md) et [feuille de route](docs/architecture/PLATFORM-ROADMAP.md)
2. [Décisions d’architecture](docs/architecture/README.md)
3. [Contrats d’application](infra/platform-contract/README.md)
4. [Staging](docs/operations/STAGING.md)
5. [Sauvegardes](docs/data/BACKUP-POLICY.md)
6. [Contrôles à lancer avant une pull request](AGENTS.md)

## Règle source-of-truth

Le repo doit contenir :

- le déclaratif durable
- la doctrine
- les conventions
- les manifests et templates utiles

Le repo ne doit pas contenir :

- kubeconfig locaux
- cache Terraform local
- fichiers `tfstate`
- artefacts machine spécifiques
