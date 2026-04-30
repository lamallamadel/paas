# PaaS Dashboard — Heroku-like UI/UX

## Vision

Le PaaS Dashboard est une interface web self-hosted qui expose les capacités du control-plane PaaS dans un navigateur, style Heroku Dashboard.

**Objectif** : rendre la plateforme K3s accessible sans terminal, avec un dashboard web découplé de l'exécution locale et des accès Kubernetes directs.

### Ce que le dashboard est
- Une interface web qui visualise et pilote le cycle de vie des applications
- Le pendant UI du contrat applicatif existant (`app-contract.schema.json`)
- Un workload self-hosted déployé sur la plateforme elle-même

### Ce que le dashboard n'est pas
- Un remplacement du control-plane ou du moteur runtime legacy
- Un outil de gestion Kubernetes généraliste (Headlamp existe pour ça)
- Un cloud public multi-tenant avec facturation

---

## Architecture

```
┌──────────────────────────────────────┐
│           Browser (SPA)              │
│  Next.js / React + Tailwind CSS     │
│  shadcn/ui pour les composants      │
└──────────────┬───────────────────────┘
               │ REST
┌──────────────▼───────────────────────┐
│       Dashboard API Routes           │
│  Next.js API Routes                 │
│  Client HTTP control-plane          │
│  Auth / RBAC / API proxy            │
└──────────────┬───────────────────────┘
               │ Control-plane HTTP API
┌──────────────▼───────────────────────┐
│          PaaS Control Plane          │
│  Operations / validators / adapters │
│  Runtime legacy derrière adapters   │
└──────────────────────────────────────┘
```

**Principe clé** : le dashboard web passe par le control-plane. Les scripts legacy restent le moteur opérationnel réel, mais ils sont contenus derrière les adapters du control-plane et ne sont plus appelés directement par les routes API du dashboard.

### Choix techniques

| Composant | Technologie | Raison |
|---|---|---|
| Frontend | Next.js + React | SSR optionnel, routing intégré, écosystème mature |
| UI Kit | Tailwind + shadcn/ui | Design moderne, composants accessibles, prototypage rapide |
| Backend | Next.js API Routes | Unifié avec le frontend, pas de serveur séparé |
| Streaming | WebSocket | Indispensable pour `paas logs --follow` |
| DB (optionnel) | SQLite | Cohérent avec les choix Ghost, pas de dépendance externe |
| Runtime | Node.js | Cohérent avec les workloads Ghost existants |

### Alternatives évaluées

| Alternative | Pourquoi non retenue |
|---|---|
| Go + HTMX | Moins riche en UX, moins cohérent avec la stack |
| Python Flask | Moins naturel pour WebSocket et UI moderne |
| Kubernetes Dashboard custom | Trop généraliste, le contrat applicatif est le bon niveau d'abstraction |

---

## Mapping CLI → UI

Chaque capacité exposée par le control-plane est mappée vers un écran ou une action dans le dashboard :

| Commande CLI | Écran UI | Description |
|---|---|---|
| `paas ps` | **App List** (accueil) | Liste des apps avec état, image, replicas |
| `paas create` | **Create App** (wizard) | Formulaire de création avec profil, image, port, host |
| `paas info` | **App Overview** | Détail complet d'une app |
| `paas status` | **App Overview > Status** | Deployments, pods, services, ingress, PVCs |
| `paas logs` | **App Overview > Logs** | Streaming temps réel + previous |
| `paas events` | **App Overview > Events** | Events K8s du namespace |
| `paas describe` | **App Overview > Diagnostics** | Describe du pod sélectionné |
| `paas doctor` | **App Overview > Health Check** | Validation complète |
| `paas deploy` | **App Overview > Deploy** (bouton) | Render + apply |
| `paas diff` | **App Overview > Diff** | Diff contrat vs cluster |
| `paas restart` | **App Overview > Actions** | Rollout restart |
| `paas delete` / `rm` | **App Overview > Actions** | Suppression avec confirmation |
| `paas render` | **App Overview > Manifests** | YAML viewer coloré |
| `paas validate` | **Create/Edit App** | Validation temps réel |
| `paas url` / `open` | **App Overview** (lien) | Lien direct vers l'app |

---

## Wireframes

### App List (page d'accueil)

```
┌────────────────────────────────────────────────────────────┐
│  PaaS Dashboard                             [+ Create App] │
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

### App Overview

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
│  Host:       ghost-registry.dev.local  [Open]              │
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

### Create App (wizard)

```
┌────────────────────────────────────────────────────────────┐
│  Create New App                                            │
├────────────────────────────────────────────────────────────┤
│                                                            │
│  Step 1 of 3 — Identity                                    │
│  App Name     [my-new-app          ]                       │
│  Profile      ( ) Default  (*) Nginx                       │
│  Image        [nginx:1.27          ]                       │
│                                                            │
│  Step 2 of 3 — Network                                     │
│  Port         [80                  ]                       │
│  Host         [my-new-app.dev.local]                       │
│  Ingress      [traefik             ]                       │
│                                                            │
│  Step 3 of 3 — Resources                                   │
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
│  [Validate]                         [Create & Deploy]      │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

### Logs Viewer

```
┌────────────────────────────────────────────────────────────┐
│  ← Apps / ghost-registry / Logs                            │
├────────────────────────────────────────────────────────────┤
│  [Live]  [Previous]  [Download]                            │
│                                                            │
│  2025-03-19T10:01:02 INFO  Server started on port 3000     │
│  2025-03-19T10:01:03 INFO  Database connected: /data/...   │
│  2025-03-19T10:01:05 INFO  Health check OK                 │
│  2025-03-19T10:02:10 INFO  GET /api/packages 200 12ms      │
│  2025-03-19T10:02:15 INFO  GET /health 200 1ms             │
│  2025-03-19T10:03:22 INFO  POST /api/packages 201 45ms     │
│  _                                                         │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

---

## API Backend

### REST

| Méthode | Route | CLI sous-jacente | Description |
|---|---|---|---|
| `GET` | `/api/apps` | `paas ps` | Liste toutes les apps |
| `POST` | `/api/apps` | `paas create` | Crée une nouvelle app |
| `GET` | `/api/apps/:name` | `paas info` | Détail d'une app |
| `GET` | `/api/apps/:name/status` | `paas status` | État live |
| `POST` | `/api/apps/:name/deploy` | `paas deploy` | Deploy du contrat |
| `GET` | `/api/apps/:name/diff` | `paas diff` | Diff contrat vs cluster |
| `POST` | `/api/apps/:name/restart` | `paas restart` | Rollout restart |
| `DELETE` | `/api/apps/:name` | `paas rm` | Suppression |
| `GET` | `/api/apps/:name/manifests` | `paas render` | Manifests rendus |
| `POST` | `/api/apps/:name/validate` | `paas validate` | Validation du contrat |
| `GET` | `/api/apps/:name/doctor` | `paas doctor` | Diagnostic complet |
| `GET` | `/api/apps/:name/events` | `paas events` | Events K8s |
| `GET` | `/api/apps/:name/url` | `paas url` | URL de l'app |

### WebSocket

| Route | CLI sous-jacente | Description |
|---|---|---|
| `ws://.../api/apps/:name/logs` | `paas logs --follow` | Streaming temps réel |
| `ws://.../api/apps/:name/logs?previous=true` | `paas logs --previous` | Logs précédents |

---

## Structure de fichiers

```
dashboard/
├── package.json
├── tsconfig.json
├── next.config.js
├── tailwind.config.js
├── Dockerfile
├── app-contract.yaml                 # Contrat PaaS du dashboard lui-même
│
├── src/
│   ├── app/                          # Next.js App Router
│   │   ├── layout.tsx
│   │   ├── page.tsx                  # App List (accueil)
│   │   ├── apps/
│   │   │   ├── new/page.tsx          # Create App wizard
│   │   │   └── [name]/
│   │   │       ├── page.tsx          # App Overview
│   │   │       ├── logs/page.tsx
│   │   │       ├── events/page.tsx
│   │   │       └── manifests/page.tsx
│   │   └── api/
│   │       └── apps/
│   │           ├── route.ts          # GET + POST /api/apps
│   │           └── [name]/
│   │               ├── route.ts
│   │               ├── deploy/route.ts
│   │               ├── restart/route.ts
│   │               ├── diff/route.ts
│   │               ├── doctor/route.ts
│   │               ├── events/route.ts
│   │               ├── manifests/route.ts
│   │               ├── validate/route.ts
│   │               └── logs/route.ts
│   │
│   ├── components/
│   │   ├── ui/                       # shadcn/ui
│   │   ├── app-card.tsx
│   │   ├── app-status-badge.tsx
│   │   ├── log-viewer.tsx
│   │   ├── yaml-viewer.tsx
│   │   ├── create-app-form.tsx
│   │   └── contract-preview.tsx
│   │
│   └── lib/
│       ├── control-plane-client.ts   # Client HTTP vers le control-plane
│       ├── contract-parser.ts
│       └── types.ts
```

---

## Modèle de données TypeScript

```typescript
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

## Intégration plateforme

### Self-hosting
Le dashboard est lui-même un workload de la plateforme :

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

Image build source:
- `.github/workflows/dashboard-image.yml` builds and publishes `ghcr.io/lamallamadel/paas-dashboard:dev`

### Accès cluster
- **Option recommandée** : ServiceAccount K8s avec RBAC strict
- **Alternative** : kubeconfig monté via secret K8s

### Accès contrats
- **Option simple** : PVC avec clone du repo Git
- **Option propre** : GitHub API pour clone/pull/push

### Authentification
Intégration Keycloak existant (`platform-shared`) via OIDC.

---

## Documents liés

| Document | Contenu |
|---|---|
| [DASHBOARD-ROADMAP.md](DASHBOARD-ROADMAP.md) | Phases de livraison, critères, estimation, risques |
| [DASHBOARD-CHECKLIST.md](DASHBOARD-CHECKLIST.md) | Tâches concrètes et actionables par phase |
| [K3S-ONBOARDING-SOURCES-AND-PLAN.md](K3S-ONBOARDING-SOURCES-AND-PLAN.md) | Sources réelles du dashboard et plan d'onboarding comme projet K3s |
| [ADR-0002](../architecture/ADR-0002-paas-dashboard-plan.md) | Décision architecturale |
| [CLI PaaS](../../infra/platform-contract/README.md) | Documentation de la CLI |
| [App Contract Schema](../../infra/platform-contract/app-contract.schema.json) | Schéma JSON du contrat |

## ADR liées
- [ADR-0002 — Dashboard PaaS UI/UX (style Heroku)](../architecture/ADR-0002-paas-dashboard-plan.md)
- [ADR-0003 — Intégration de l’identité fédérale (Keycloak) dans le PaaS](../architecture/ADR-0003-federal-identity-keycloak.md)
- [ADR-0004 — RBAC plateforme et gouvernance des actions du PaaS](../architecture/ADR-0004-platform-rbac-and-action-governance.md)
