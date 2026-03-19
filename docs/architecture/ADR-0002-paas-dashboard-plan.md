# ADR-0002 — Plan : Dashboard PaaS UI/UX (style Heroku)

## Statut
Draft — plan uniquement, pas de code

## Contexte

Le repo dispose aujourd'hui d'une CLI PaaS fonctionnelle (`infra/scripts/paas/paas.sh`) qui couvre le cycle de vie complet d'une application :
- `create`, `validate`, `render`, `deploy`, `status`, `logs`, `restart`, `info`, `rm`, `doctor`, `diff`, `exec`, `describe`, `events`, `ps`, `url`, `open`

Le contrat applicatif (`app-contract.schema.json`) et le contrat gateway (`gateway-contract.schema.json`) formalisent déjà toute la donnée nécessaire.

**Prochaine étape** : exposer ces mêmes capacités dans une interface web moderne, style Heroku Dashboard, pour rendre la plateforme accessible sans terminal.

---

## 1. Vision produit

### Ce que le dashboard est
- Une interface web self-hosted qui expose les capacités de la CLI PaaS dans un navigateur
- Un outil visuel pour créer, déployer, surveiller et gérer des applications sur la plateforme K3s
- Le pendant UI du contrat applicatif existant

### Ce que le dashboard n'est pas
- Un remplacement de la CLI (la CLI reste l'outil de référence)
- Un outil de gestion Kubernetes généraliste (Headlamp existe déjà pour ça)
- Un cloud public multi-tenant avec facturation

---

## 2. Mapping CLI → UI

| Commande CLI | Écran UI | Description |
|---|---|---|
| `paas ps` | **App List** (page d'accueil) | Liste toutes les apps déployées avec état, image, replicas |
| `paas create` | **Create App** (formulaire) | Wizard de création d'app avec profil, image, port, host |
| `paas info` | **App Overview** | Détail d'une app : nom, namespace, image, replicas, host, URL |
| `paas status` | **App Overview > Status** | Deployments, pods, services, ingress, PVCs |
| `paas logs` | **App Overview > Logs** | Streaming de logs en temps réel (+ previous) |
| `paas events` | **App Overview > Events** | Events K8s du namespace de l'app |
| `paas describe` | **App Overview > Diagnostics** | Describe du pod sélectionné |
| `paas doctor` | **App Overview > Health Check** | Validation complète : contrat, render, kustomize, cluster |
| `paas deploy` | **App Overview > Deploy** (bouton) | Render + apply du contrat |
| `paas diff` | **App Overview > Diff** | Diff entre le contrat local et l'état cluster |
| `paas restart` | **App Overview > Actions** | Rollout restart |
| `paas delete` / `rm` | **App Overview > Actions** | Suppression avec confirmation |
| `paas render` | **App Overview > Manifests** | Visualisation des manifests générés (YAML viewer) |
| `paas validate` | **Create/Edit App** | Validation en temps réel du contrat |
| `paas url` / `open` | **App Overview** (lien cliquable) | Lien direct vers l'app |

---

## 3. Architecture technique proposée

### 3.1 Stack recommandée

```
┌──────────────────────────────────────┐
│           Browser (SPA)              │
│  Next.js / React + Tailwind CSS     │
│  shadcn/ui pour les composants      │
└──────────────┬───────────────────────┘
               │ REST / WebSocket
┌──────────────▼───────────────────────┐
│         Backend API (Node.js)        │
│  Express ou Fastify                  │
│  Exécute la CLI PaaS sous-jacente   │
│  WebSocket pour logs streaming      │
└──────────────┬───────────────────────┘
               │ shell exec + kubeconfig
┌──────────────▼───────────────────────┐
│     CLI PaaS existante (bash)        │
│     + Python renderers              │
│     + kubectl / kustomize           │
└──────────────────────────────────────┘
```

**Principe clé** : le backend est un **wrapper API autour de la CLI existante**. Il ne réimplémente pas la logique — il orchestre `paas.sh` et parse ses sorties. Cela permet :
- de garder la CLI comme source of truth
- d'évoluer la CLI et l'UI indépendamment
- de minimiser la duplication de logique

### 3.2 Justification du choix technique

| Choix | Raison |
|---|---|
| **Node.js (backend)** | Cohérent avec les workloads Ghost (Node.js), WebSocket natif, écosystème riche |
| **Next.js (frontend)** | SSR optionnel, routing intégré, écosystème React mature |
| **Tailwind + shadcn/ui** | Design system moderne, composants accessibles, prototypage rapide |
| **SQLite (optionnel)** | Cohérent avec les choix Ghost, pas besoin de DB externe pour le dashboard |
| **WebSocket** | Indispensable pour le streaming de logs (`paas logs --follow`) |

### 3.3 Alternative évaluée

| Alternative | Pourquoi non retenue |
|---|---|
| Go + HTMX | Plus simple mais moins riche en UX, moins cohérent avec la stack existante |
| Python Flask | Possible mais moins naturel pour WebSocket et UI moderne |
| Kubernetes Dashboard custom | Trop généraliste, le contrat applicatif est le bon niveau d'abstraction |

---

## 4. Wireframes — Écrans principaux

### 4.1 App List (page d'accueil)

```
┌────────────────────────────────────────────────────────────┐
│  🟣 PaaS Dashboard                          [+ Create App] │
├────────────────────────────────────────────────────────────┤
│                                                            │
│  ┌─ ghost-registry ──────────────────────────────────────┐ │
│  │ ● Running    ghcr.io/.../ghost-registry:dev    1/1    │ │
│  │ ghost-registry.dev.local         project-ghost-reg... │ │
│  └───────────────────────────────────────────────────────┘ │
│                                                            │
│  ┌─ ghost-deployments ───────────────────────────────────┐ │
│  │ ● Running    ghcr.io/.../ghost-marketplace:dev 1/1    │ │
│  │ ghost-deployments.dev.local      project-ghost-dep... │ │
│  └───────────────────────────────────────────────────────┘ │
│                                                            │
│  ┌─ pilot-app ───────────────────────────────────────────┐ │
│  │ ● Running    nginxdemos/hello:plain-text        1/1   │ │
│  │ pilot.dev.local                  project-pilot        │ │
│  └───────────────────────────────────────────────────────┘ │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

### 4.2 App Overview

```
┌────────────────────────────────────────────────────────────┐
│  ← Apps / ghost-registry                                   │
├─────────┬─────────┬──────┬────────┬──────────┬────────────┤
│ Overview│ Status  │ Logs │ Events │ Manifests│  Actions   │
├─────────┴─────────┴──────┴────────┴──────────┴────────────┤
│                                                            │
│  Name:       ghost-registry                                │
│  Namespace:  project-ghost-registry                        │
│  Image:      ghcr.io/lamallamadel/ghost-registry:dev       │
│  Replicas:   1                                             │
│  Port:       3000                                          │
│  Host:       ghost-registry.dev.local  [↗ Open]            │
│  Profile:    default                                       │
│  Health:     /health                                       │
│                                                            │
│  ┌─ Quick Actions ─────────────────────────────────────┐   │
│  │ [Deploy]  [Restart]  [Diff]  [Doctor]  [Delete]     │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                            │
│  ┌─ Live Status ───────────────────────────────────────┐   │
│  │ Deployment: ghost-registry  1/1 ready               │   │
│  │ Pod: ghost-registry-6f8b...  Running  10m           │   │
│  │ Service: ghost-registry  ClusterIP  3000            │   │
│  │ Ingress: ghost-registry  ghost-registry.dev.local   │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

### 4.3 Create App (wizard)

```
┌────────────────────────────────────────────────────────────┐
│  Create New App                                            │
├────────────────────────────────────────────────────────────┤
│                                                            │
│  Step 1 of 3 — Identity                                    │
│                                                            │
│  App Name     [my-new-app          ]                       │
│  Profile      ( ) Default  (●) Nginx                       │
│  Image        [nginx:1.27          ]                       │
│                                                            │
│  Step 2 of 3 — Network                                     │
│                                                            │
│  Port         [80                  ]                       │
│  Host         [my-new-app.dev.local]                       │
│  Ingress      [traefik             ]                       │
│                                                            │
│  Step 3 of 3 — Resources                                   │
│                                                            │
│  CPU Request  [100m ] CPU Limit  [500m ]                   │
│  Mem Request  [128Mi] Mem Limit  [512Mi]                   │
│  Replicas     [1    ]                                      │
│                                                            │
│  ┌─ Contract Preview (live YAML) ──────────────────────┐   │
│  │ name: my-new-app                                    │   │
│  │ namespace: project-my-new-app                       │   │
│  │ image: nginx:1.27                                   │   │
│  │ port: 80                                            │   │
│  │ ...                                                 │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                            │
│  [Validate]                         [Create & Deploy →]    │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

### 4.4 Logs Viewer

```
┌────────────────────────────────────────────────────────────┐
│  ← Apps / ghost-registry / Logs                            │
├────────────────────────────────────────────────────────────┤
│  [● Live]  [Previous]  [Download]                          │
│                                                            │
│  2025-03-19T10:01:02 INFO  Server started on port 3000     │
│  2025-03-19T10:01:03 INFO  Database connected: /data/...   │
│  2025-03-19T10:01:05 INFO  Health check OK                 │
│  2025-03-19T10:02:10 INFO  GET /api/packages 200 12ms      │
│  2025-03-19T10:02:15 INFO  GET /health 200 1ms             │
│  2025-03-19T10:03:22 INFO  POST /api/packages 201 45ms     │
│  █                                                         │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

---

## 5. API Backend — Endpoints

### 5.1 REST API

| Méthode | Route | CLI sous-jacente | Description |
|---|---|---|---|
| `GET` | `/api/apps` | `paas ps` | Liste toutes les apps |
| `POST` | `/api/apps` | `paas create` | Crée une nouvelle app |
| `GET` | `/api/apps/:name` | `paas info` | Détail d'une app |
| `GET` | `/api/apps/:name/status` | `paas status` | État live (deploy, pods, svc, ingress) |
| `POST` | `/api/apps/:name/deploy` | `paas deploy` | Deploy du contrat |
| `GET` | `/api/apps/:name/diff` | `paas diff` | Diff contrat vs cluster |
| `POST` | `/api/apps/:name/restart` | `paas restart` | Rollout restart |
| `DELETE` | `/api/apps/:name` | `paas rm` | Suppression de l'app |
| `GET` | `/api/apps/:name/manifests` | `paas render` | Manifests YAML rendus |
| `POST` | `/api/apps/:name/validate` | `paas validate` | Validation du contrat |
| `GET` | `/api/apps/:name/doctor` | `paas doctor` | Diagnostic complet |
| `GET` | `/api/apps/:name/events` | `paas events` | Events K8s |
| `GET` | `/api/apps/:name/url` | `paas url` | URL de l'app |

### 5.2 WebSocket

| Route | CLI sous-jacente | Description |
|---|---|---|
| `ws://host/api/apps/:name/logs` | `paas logs --follow` | Streaming temps réel |
| `ws://host/api/apps/:name/logs?previous=true` | `paas logs --previous` | Logs du conteneur précédent |

---

## 6. Structure de fichiers proposée

```
dashboard/
├── package.json
├── tsconfig.json
├── next.config.js
├── tailwind.config.js
│
├── src/
│   ├── app/                          # Next.js App Router
│   │   ├── layout.tsx                # Layout principal
│   │   ├── page.tsx                  # App List (accueil)
│   │   ├── apps/
│   │   │   ├── new/page.tsx          # Create App wizard
│   │   │   └── [name]/
│   │   │       ├── page.tsx          # App Overview
│   │   │       ├── logs/page.tsx     # Logs viewer
│   │   │       ├── events/page.tsx   # Events
│   │   │       └── manifests/page.tsx # Manifests YAML
│   │   └── api/                      # API routes (Next.js)
│   │       └── apps/
│   │           ├── route.ts          # GET /api/apps, POST /api/apps
│   │           └── [name]/
│   │               ├── route.ts      # GET /api/apps/:name
│   │               ├── deploy/route.ts
│   │               ├── restart/route.ts
│   │               ├── diff/route.ts
│   │               ├── doctor/route.ts
│   │               ├── events/route.ts
│   │               ├── manifests/route.ts
│   │               ├── validate/route.ts
│   │               └── logs/route.ts # WebSocket endpoint
│   │
│   ├── components/
│   │   ├── ui/                       # shadcn/ui components
│   │   ├── app-card.tsx              # Card dans la liste
│   │   ├── app-status-badge.tsx      # Badge d'état (Running, Error, etc.)
│   │   ├── log-viewer.tsx            # Composant logs streaming
│   │   ├── yaml-viewer.tsx           # Composant YAML avec coloration
│   │   ├── create-app-form.tsx       # Formulaire de création
│   │   └── contract-preview.tsx      # Preview live du contrat YAML
│   │
│   └── lib/
│       ├── paas-cli.ts               # Wrapper TypeScript autour de paas.sh
│       ├── contract-parser.ts        # Lecture/écriture des contrats YAML
│       └── types.ts                  # Types TypeScript (AppContract, etc.)
│
├── Dockerfile                        # Image container du dashboard
└── app-contract.yaml                 # Contrat PaaS pour le dashboard lui-même
```

---

## 7. Modèle de données TypeScript

```typescript
// Correspond exactement à app-contract.schema.json
interface AppContract {
  name: string
  namespace: string
  image: string
  port: number
  healthPath: string
  replicas?: number
  scope?: 'project' | 'shared'
  containerName?: string
  command?: string[]
  args?: string[]
  env?: EnvVar[]
  configMapName?: string
  configMapData?: Record<string, string>
  secretName?: string
  serviceAccountName?: string
  imagePullSecretName?: string
  pvcMounts?: PvcMount[]
  ingress?: { host: string; className?: string; middleware?: string }
  service?: { port?: number; ports?: ServicePort[] }
  resources?: { requests?: Resources; limits?: Resources }
  readinessProbe?: Probe
  livenessProbe?: Probe
  deploymentStrategy?: { type: string }
}

interface AppInfo extends AppContract {
  url: string | null
  profile: 'default' | 'nginx'
  live?: {
    deployment: DeploymentStatus
    pods: PodStatus[]
    services: ServiceStatus[]
    ingresses: IngressStatus[]
  }
}
```

---

## 8. Plan de livraison par phases

### Phase 1 — Fondation (lecture seule)
**Objectif** : voir l'état de la plateforme dans un navigateur.

Livrables :
- Backend API : `GET /api/apps`, `GET /api/apps/:name`, `GET /api/apps/:name/status`
- Frontend : App List + App Overview
- Container Docker + contrat PaaS pour le dashboard lui-même
- Le dashboard se déploie sur la plateforme via sa propre CLI

Critère de sortie :
- Le dashboard est accessible via `dashboard.dev.local`
- On voit les 3 apps existantes (pilot, ghost-registry, ghost-deployments) avec leur état

### Phase 2 — Observabilité (logs + events)
**Objectif** : remplacer le terminal pour le debugging basique.

Livrables :
- WebSocket streaming de logs
- Viewer d'events K8s
- Manifests YAML viewer

Critère de sortie :
- On peut suivre les logs en temps réel depuis le navigateur
- On peut voir les events et les manifests générés

### Phase 3 — Actions (écriture)
**Objectif** : agir sur les apps sans terminal.

Livrables :
- Boutons Deploy, Restart, Delete avec confirmations
- Diff viewer (avant deploy)
- Doctor (health check complet)

Critère de sortie :
- On peut restart une app depuis l'UI
- On peut voir le diff avant de déployer

### Phase 4 — Création (wizard)
**Objectif** : onboarder une nouvelle app sans écrire de YAML.

Livrables :
- Formulaire de création avec preview YAML live
- Validation en temps réel du contrat
- Choix de profil (default/nginx)
- Deploy après création

Critère de sortie :
- On peut créer et déployer une nouvelle app entièrement depuis le navigateur

### Phase 5 — Polish
**Objectif** : expérience utilisateur Heroku-grade.

Livrables :
- Notifications en temps réel (deploy en cours, terminé, erreur)
- Thème clair/sombre
- Responsive mobile
- Authentification (intégration Keycloak existant)

---

## 9. Intégration avec la plateforme existante

### Self-hosting
Le dashboard est lui-même un workload de la plateforme. Son contrat :

```yaml
name: paas-dashboard
namespace: platform-dashboard
scope: shared
image: ghcr.io/lamallamadel/paas-dashboard:dev
port: 3000
healthPath: /api/health
replicas: 1
service:
  port: 3000
ingress:
  host: dashboard.dev.local
  className: traefik
```

### Accès au cluster
Le backend a besoin d'un kubeconfig pour interagir avec le cluster. Options :
1. **ServiceAccount K8s** (recommandé) : le pod du dashboard a un SA avec les permissions nécessaires
2. **kubeconfig monté** : monter un kubeconfig via secret

### Accès aux fichiers contrats
Le backend a besoin d'accès au repo Git pour lire/écrire les contrats. Options :
1. **Volume monté** (simple) : PVC contenant un clone du repo
2. **Git API** (propre) : le backend clone/pull/push via GitHub API

### Authentification
Intégration avec Keycloak existant dans `platform-shared` via OIDC.

---

## 10. Risques et mitigations

| Risque | Impact | Mitigation |
|---|---|---|
| Wrapper CLI fragile (parsing stdout) | Les changements CLI cassent l'API | Stabiliser le format de sortie CLI, ajouter `--json` à `paas.sh` |
| Permissions cluster trop larges | Sécurité | RBAC strict pour le ServiceAccount dashboard |
| Dashboard devient un SPOF | Opérationnel | La CLI reste toujours disponible en fallback |
| Complexité prématurée | Surcharge | Livraison par phases, Phase 1 en lecture seule |

### Pré-requis techniques avant Phase 1
1. Ajouter un mode `--json` / `--output json` à `paas.sh` pour que le backend parse du JSON structuré plutôt que du texte libre
2. Documenter les codes de sortie de la CLI
3. Stabiliser le format de `paas ps` et `paas info`

---

## 11. Estimation d'effort

| Phase | Composants touchés | Complexité |
|---|---|---|
| Phase 1 — Lecture | Backend API (3 routes), Frontend (2 pages), Docker | Faible — wrapper CLI + UI basique |
| Phase 2 — Logs | WebSocket server, Log viewer component | Moyenne — streaming temps réel |
| Phase 3 — Actions | Backend API (4 routes), UI boutons + confirmations | Faible — endpoints simples |
| Phase 4 — Wizard | Formulaire multi-step, validation live, YAML preview | Moyenne — UX complexe |
| Phase 5 — Polish | Auth, notifications, responsive, thème | Moyenne — transverse |

---

## 12. Décision

Ce plan est soumis pour validation avant toute implémentation.

Prochaine action recommandée :
1. Valider ce plan
2. Ajouter `--json` à `paas.sh` (pré-requis)
3. Implémenter Phase 1

---

## Références
- `infra/scripts/paas/paas.sh` — CLI PaaS existante
- `infra/platform-contract/app-contract.schema.json` — Schéma du contrat applicatif
- `infra/gateway-contract/gateway-contract.schema.json` — Schéma du contrat gateway
- `docs/architecture/PLATFORM-BLUEPRINT.md` — Blueprint plateforme
- `docs/architecture/PLATFORM-ROADMAP.md` — Roadmap plateforme
