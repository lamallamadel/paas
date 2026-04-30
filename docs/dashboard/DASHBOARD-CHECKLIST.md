# PaaS Dashboard — Checklist d'implémentation

Checklist actionable par phase. Chaque tâche est indépendante et cochable.
Référence : [DASHBOARD-ROADMAP.md](DASHBOARD-ROADMAP.md) pour le contexte et les critères de sortie.

---

## Phase 0 — Pré-requis CLI

### `paas.sh` — Mode JSON

- [x] Ajouter un flag `--output json` global à `paas.sh`
- [x] `paas ps --output json` retourne un tableau JSON d'objets `{ name, namespace, image, replicas, ready, available }`
- [x] `paas info --output json` retourne un objet JSON complet (identité + live status)
- [x] `paas status --output json` retourne les deployments, pods, services, ingress en JSON
- [x] `paas events --output json` retourne les events en JSON
- [x] `paas doctor --output json` retourne les étapes de diagnostic en JSON avec status OK/WARN/ERROR
- [x] `paas diff --output json` retourne le diff en JSON (ou texte brut encapsulé)
- [x] `paas validate --output json` retourne `{ valid: true/false, errors: [...] }`
- [x] `paas render --output json` retourne les paths des fichiers rendus en JSON
- [x] `paas deploy --output json` retourne `{ name, namespace, success, output }`
- [x] `paas rm --output json` retourne `{ name, namespace, success, output, purged }`
- [x] `paas restart --output json` retourne `{ name, namespace, success, output }`
- [x] `paas refresh --output json` retourne `{ name, namespace, success, output }`
- [x] `paas create --output json` retourne `{ name, contractPath, profile, source }`
- [x] `paas build --output json` retourne `{ name, namespace, success, output, image }`
- [x] `paas logs --output json` retourne `{ name, namespace, pod, container, lines[] }` (non-follow)
- [x] `paas pod --output json` retourne `{ name, namespace, pod }`
- [x] `paas describe --output json` retourne `{ name, namespace, pod, description }`
- [x] `paas url --output json` retourne `{ name, url }`

### Documentation CLI

- [x] Documenter les codes de sortie (0 = OK, 1 = erreur, 2 = avertissement)
- [x] Documenter le format JSON de chaque commande dans `infra/platform-contract/README.md`
- [ ] Ajouter des tests de non-régression sur le format JSON (`bash -c` avec `jq` validation)

---

## Phase 1 — Fondation (lecture seule)

### Scaffolding projet

- [x] Créer `dashboard/` à la racine du repo
- [x] `npx create-next-app@latest` avec TypeScript, Tailwind, App Router
- [x] Configurer ESLint cohérent avec le reste du repo
- [x] Créer `dashboard/Dockerfile` (multi-stage build)
- [x] Créer `dashboard/app-contract.yaml` (contrat PaaS du dashboard)
- [x] Ajouter le build du dashboard dans `.github/workflows/repo-validation.yml`

### Backend API — Lecture

- [x] `src/lib/control-plane-client.ts` — client HTTP vers le control-plane
- [x] `src/lib/types.ts` — types TypeScript alignés sur `app-contract.schema.json`
- [x] `src/app/api/apps/route.ts` — `GET /api/apps` via le control-plane
- [x] `src/app/api/apps/[name]/route.ts` — `GET /api/apps/:name` via le control-plane
- [x] `src/app/api/apps/[name]/status/route.ts` — `GET /api/apps/:name/status`
- [x] Gestion d'erreurs : codes HTTP cohérents, messages JSON structurés
- [x] Tests historiques du wrapper CLI ; routes dashboard migrées vers le control-plane

### Frontend — Pages

- [x] `src/app/layout.tsx` — layout principal avec navigation
- [x] `src/app/page.tsx` — App List (accueil)
- [x] `src/components/app-card.tsx` — carte d'une app dans la liste
- [x] `src/components/app-status-badge.tsx` — badge Running / Error / Pending
- [x] `src/app/apps/[name]/page.tsx` — App Overview (info + status live)
- [x] Polling ou refresh automatique du status (intervalle 10s)
- [x] État vide : message quand aucune app n'est déployée

### Déploiement

- [x] Build de l'image Docker localement
- [x] Push vers GHCR (`ghcr.io/lamallamadel/paas-dashboard:dev`)
- [x] Deploy via `paas deploy dashboard/app-contract.yaml`
- [x] Vérifier l'accès via `dashboard.dev.local`

### Validation

- [x] Les 3 apps existantes sont visibles dans la liste
- [x] Le clic sur une app affiche son overview complet
- [x] Le dashboard lui-même est visible dans la liste (self-reference)

---

## Phase 2 — Observabilité

### Logs

- [x] `src/app/api/apps/[name]/logs/route.ts` — endpoint WebSocket
- [x] Côté serveur : spawn `paas logs --follow` en child process, pipe vers WS
- [x] `src/components/log-viewer.tsx` — composant avec auto-scroll, couleurs par niveau
- [x] `src/app/apps/[name]/logs/page.tsx` — page logs
- [x] Bouton toggle Live / Pause
- [x] Bouton Previous (logs du conteneur précédent)
- [x] Bouton Download (export en fichier texte)
- [x] Gestion de la reconnexion WebSocket en cas de coupure

### Events

- [x] `src/app/api/apps/[name]/events/route.ts` — `GET` avec `paas events --output json`
- [x] `src/app/apps/[name]/events/page.tsx` — tableau d'events trié par timestamp
- [x] Colonne type (Normal / Warning), message, objet, timestamp
- [x] Refresh automatique (polling 15s)

### Manifests

- [x] `src/app/api/apps/[name]/manifests/route.ts` — `GET` avec `paas render --output json`
- [x] `src/components/yaml-viewer.tsx` — viewer YAML avec coloration syntaxique
- [x] `src/app/apps/[name]/manifests/page.tsx` — liste des fichiers rendus, clic pour voir

---

## Phase 3 — Actions

### Endpoints

- [x] `src/app/api/apps/[name]/deploy/route.ts` — `POST` → `paas deploy`
- [x] `src/app/api/apps/[name]/restart/route.ts` — `POST` → `paas restart`
- [x] `src/app/api/apps/[name]/route.ts` — `DELETE` → `paas rm`
- [x] `src/app/api/apps/[name]/diff/route.ts` — `GET` → `paas diff`
- [x] `src/app/api/apps/[name]/doctor/route.ts` — `GET` → `paas doctor`

### Frontend

- [x] Bouton Deploy avec spinner + feedback (succès/erreur)
- [x] Bouton Restart avec spinner + feedback
- [x] Bouton Delete avec modale de confirmation (taper le nom de l'app)
- [x] Page/panneau Diff avec vue côte-à-côte (ou unified diff)
- [x] Page/panneau Doctor avec checklist visuelle (OK / WARN / ERROR par étape)
- [x] Désactiver les boutons pendant qu'une action est en cours

### Sécurité

- [x] Rate limiting sur les endpoints d'écriture
- [x] Logs d'audit des actions (qui a fait quoi, quand)

---

## Phase 4 — Création

### Backend

- [x] `src/app/api/apps/route.ts` — `POST /api/apps` → `paas create`
- [x] `src/app/api/apps/[name]/validate/route.ts` — `POST` → `paas validate`
- [x] Validation côté serveur du contrat avant création

### Frontend

- [x] `src/app/apps/new/page.tsx` — wizard multi-step
- [x] `src/components/create-app-form.tsx` — formulaire avec 3 étapes
  - [x] Step 1 : Identity (name, profile, image)
  - [x] Step 2 : Network (port, host, ingress class)
  - [x] Step 3 : Resources (CPU, memory, replicas)
- [x] `src/components/contract-preview.tsx` — preview YAML live pendant la saisie
- [x] Validation en temps réel (JSON Schema côté client)
- [x] Message d'erreur clair si le nom d'app existe déjà
- [x] Bouton "Create & Deploy" qui enchaîne création + deploy
- [x] Redirect vers l'App Overview après création réussie

---

## Phase 5 — Polish

### Auth

- [x] Intégration Keycloak OIDC
- [x] Middleware Next.js de vérification du token
- [x] Page de login / redirect vers Keycloak
- [x] Affichage du user connecté dans le header
- [x] Gestion du logout

### UX

- [x] Notifications toast (deploy en cours, terminé, erreur)
- [x] Thème clair/sombre avec toggle persisté (localStorage)
- [x] Responsive : navigation mobile (hamburger menu)
- [x] Responsive : tableaux scrollables sur petit écran
- [x] Search/filter dans la liste des apps
- [ ] Favoris/pinning d'apps
- [ ] Raccourcis clavier (K pour search, R pour refresh)

### Qualité

- [x] Tests unitaires (Vitest) RBAC + validation + chemins control-plane
- [x] Tests E2E (Playwright) sur les flux principaux — scaffold en place
- [ ] Tests d'accessibilité (axe-core)
- [ ] Lighthouse score > 90 (performance, accessibility, best practices)
- [x] Documentation API control-plane (`control-plane/openapi.yaml`) alignée sur les routes serveur

---

## Phase 6 — Projects

### Schema + Validation

- [x] `infra/platform-contract/project-contract.schema.json` — project contract JSON Schema
- [x] `infra/scripts/platform/validate-project-contract.py` — schema validator
- [x] Example contracts: `project-pilot.project.yaml`, `project-ghost.project.yaml`, `project-dashboard.project.yaml`

### Renderers

- [x] `infra/scripts/platform/render-project-bundle.py` — orchestrator (namespace, quota, limits, netpol, services, apps, telemetry, kustomization)
- [x] `infra/scripts/platform/renderers/render-service-postgres.py` — shared/dedicated postgres
- [x] `infra/scripts/platform/renderers/render-service-redis.py` — shared/dedicated redis
- [x] `infra/scripts/platform/renderers/render-service-minio.py` — shared/dedicated minio
- [x] `infra/scripts/platform/renderers/render-service-nats.py` — shared/dedicated nats
- [x] `infra/scripts/platform/renderers/render-telemetry.py` — ServiceMonitor rendering
- [x] `--skip-namespace-resources` flag on `render-app-bundle.py` for project-level rendering

### CLI

- [x] `paas project create` — scaffold a new project.yaml
- [x] `paas project list` — list all project contracts
- [x] `paas project info <name>` — project details + live status
- [x] `paas project validate <contract>` — validate project contract
- [x] `paas project render <contract>` — render project bundle
- [x] `paas project deploy <contract>` — validate + render + apply
- [x] `paas project status <name>` — live cluster status
- [x] `paas project doctor <name>` — health check
- [x] `paas project diff <name>` — local vs cluster diff
- [x] `paas project events <name>` — namespace events
- [x] `paas project rm <name>` — delete project namespace
- [x] All commands support `--output json`

### Dashboard API

- [x] `GET /api/projects` — list projects
- [x] `POST /api/projects` — create project
- [x] `GET /api/projects/:name` — project info
- [x] `DELETE /api/projects/:name` — delete project
- [x] `GET /api/projects/:name/status` — live status
- [x] `POST /api/projects/:name/deploy` — deploy project
- [x] `GET /api/projects/:name/doctor` — health check
- [x] `GET /api/projects/:name/diff` — diff
- [x] `GET /api/projects/:name/events` — events

### Dashboard Frontend

- [x] Project list page with ProjectCard components
- [x] Project overview page (identity, quotas, apps, services, pods)
- [x] Project apps page (linked to app detail pages)
- [x] Project services page (mode badges, live status)
- [x] Project status page (deployments, pods, services, ingresses, PVCs)
- [x] Project events page (auto-refresh 15s)
- [x] Project diff page
- [x] Project doctor page (StatusChip ok/warn/error)
- [x] Project create page (name input + validation)
- [x] ProjectTabBar navigation component
- [x] "Projects" link in global navigation

### Migration + Deployment

- [x] `apply-project.sh` accepts `.project.yaml` contracts (validate → render → apply)
- [x] `reconcile-dev.sh` iterates over project contracts after legacy applies
- [x] Legacy kustomize project dirs remain fully functional

---

## Hors scope (explicitement exclu)

- [ ] ~~Gestion multi-cluster~~
- [ ] ~~Gestion des secrets depuis l'UI~~ (Infisical est l'outil dédié)
- [ ] ~~Édition directe des manifests YAML~~ (le contrat est la source of truth)
- [ ] ~~Monitoring/alerting~~ (Grafana/Prometheus est l'outil dédié)
- [ ] ~~CI/CD pipeline management~~ (GitHub Actions est l'outil dédié)
- [ ] ~~Facturation / billing~~

---

## Documents liés

- [README.md](README.md) — Vision, architecture, wireframes
- [DASHBOARD-ROADMAP.md](DASHBOARD-ROADMAP.md) — Phases, critères, estimation, risques
- [ADR-0002](../architecture/ADR-0002-paas-dashboard-plan.md) — Décision architecturale
