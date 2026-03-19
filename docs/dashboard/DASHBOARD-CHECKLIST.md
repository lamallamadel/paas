# PaaS Dashboard — Checklist d'implémentation

Checklist actionable par phase. Chaque tâche est indépendante et cochable.
Référence : [DASHBOARD-ROADMAP.md](DASHBOARD-ROADMAP.md) pour le contexte et les critères de sortie.

---

## Phase 0 — Pré-requis CLI

### `paas.sh` — Mode JSON

- [ ] Ajouter un flag `--output json` global à `paas.sh`
- [ ] `paas ps --output json` retourne un tableau JSON d'objets `{ name, namespace, image, replicas, ready, available }`
- [ ] `paas info --output json` retourne un objet JSON complet (identité + live status)
- [ ] `paas status --output json` retourne les deployments, pods, services, ingress en JSON
- [ ] `paas events --output json` retourne les events en JSON
- [ ] `paas doctor --output json` retourne les étapes de diagnostic en JSON avec status OK/WARN/ERROR
- [ ] `paas diff --output json` retourne le diff en JSON (ou texte brut encapsulé)
- [ ] `paas validate --output json` retourne `{ valid: true/false, errors: [...] }`
- [ ] `paas render --output json` retourne les paths des fichiers rendus en JSON

### Documentation CLI

- [ ] Documenter les codes de sortie (0 = OK, 1 = erreur, 2 = avertissement)
- [ ] Documenter le format JSON de chaque commande dans `infra/platform-contract/README.md`
- [ ] Ajouter des tests de non-régression sur le format JSON (`bash -c` avec `jq` validation)

---

## Phase 1 — Fondation (lecture seule)

### Scaffolding projet

- [ ] Créer `dashboard/` à la racine du repo
- [ ] `npx create-next-app@latest` avec TypeScript, Tailwind, App Router
- [ ] Installer `shadcn/ui` et configurer les composants de base
- [ ] Configurer ESLint + Prettier cohérent avec le reste du repo
- [ ] Créer `dashboard/Dockerfile` (multi-stage build)
- [ ] Créer `dashboard/app-contract.yaml` (contrat PaaS du dashboard)
- [ ] Ajouter le build du dashboard dans `.github/workflows/repo-validation.yml`

### Backend API — Lecture

- [ ] `src/lib/paas-cli.ts` — wrapper TypeScript qui exécute `paas.sh` et parse le JSON
- [ ] `src/lib/types.ts` — types TypeScript alignés sur `app-contract.schema.json`
- [ ] `src/app/api/apps/route.ts` — `GET /api/apps` (liste des apps via `paas ps --output json`)
- [ ] `src/app/api/apps/[name]/route.ts` — `GET /api/apps/:name` (info via `paas info --output json`)
- [ ] `src/app/api/apps/[name]/status/route.ts` — `GET /api/apps/:name/status`
- [ ] Gestion d'erreurs : codes HTTP cohérents, messages JSON structurés
- [ ] Tests unitaires du wrapper `paas-cli.ts` (mock des appels shell)

### Frontend — Pages

- [ ] `src/app/layout.tsx` — layout principal avec navigation
- [ ] `src/app/page.tsx` — App List (accueil)
- [ ] `src/components/app-card.tsx` — carte d'une app dans la liste
- [ ] `src/components/app-status-badge.tsx` — badge Running / Error / Pending
- [ ] `src/app/apps/[name]/page.tsx` — App Overview (info + status live)
- [ ] Polling ou refresh automatique du status (intervalle 10s)
- [ ] État vide : message quand aucune app n'est déployée

### Déploiement

- [ ] Build de l'image Docker localement
- [ ] Push vers GHCR (`ghcr.io/lamallamadel/paas-dashboard:dev`)
- [ ] Deploy via `paas deploy dashboard/app-contract.yaml`
- [ ] Vérifier l'accès via `dashboard.dev.local`

### Validation

- [ ] Les 3 apps existantes sont visibles dans la liste
- [ ] Le clic sur une app affiche son overview complet
- [ ] Le dashboard lui-même est visible dans la liste (self-reference)

---

## Phase 2 — Observabilité

### Logs

- [ ] `src/app/api/apps/[name]/logs/route.ts` — endpoint WebSocket
- [ ] Côté serveur : spawn `paas logs --follow --output json` en child process, pipe vers WS
- [ ] `src/components/log-viewer.tsx` — composant avec auto-scroll, couleurs par niveau
- [ ] `src/app/apps/[name]/logs/page.tsx` — page logs
- [ ] Bouton toggle Live / Pause
- [ ] Bouton Previous (logs du conteneur précédent)
- [ ] Bouton Download (export en fichier texte)
- [ ] Gestion de la reconnexion WebSocket en cas de coupure

### Events

- [ ] `src/app/api/apps/[name]/events/route.ts` — `GET` avec `paas events --output json`
- [ ] `src/app/apps/[name]/events/page.tsx` — tableau d'events trié par timestamp
- [ ] Colonne type (Normal / Warning), message, objet, timestamp
- [ ] Refresh automatique (polling 15s)

### Manifests

- [ ] `src/app/api/apps/[name]/manifests/route.ts` — `GET` avec `paas render --output json`
- [ ] `src/components/yaml-viewer.tsx` — viewer YAML avec coloration syntaxique
- [ ] `src/app/apps/[name]/manifests/page.tsx` — liste des fichiers rendus, clic pour voir

---

## Phase 3 — Actions

### Endpoints

- [ ] `src/app/api/apps/[name]/deploy/route.ts` — `POST` → `paas deploy`
- [ ] `src/app/api/apps/[name]/restart/route.ts` — `POST` → `paas restart`
- [ ] `src/app/api/apps/[name]/route.ts` — `DELETE` → `paas rm`
- [ ] `src/app/api/apps/[name]/diff/route.ts` — `GET` → `paas diff`
- [ ] `src/app/api/apps/[name]/doctor/route.ts` — `GET` → `paas doctor`

### Frontend

- [ ] Bouton Deploy avec spinner + feedback (succès/erreur)
- [ ] Bouton Restart avec spinner + feedback
- [ ] Bouton Delete avec modale de confirmation (taper le nom de l'app)
- [ ] Page/panneau Diff avec vue côte-à-côte (ou unified diff)
- [ ] Page/panneau Doctor avec checklist visuelle (OK / WARN / ERROR par étape)
- [ ] Désactiver les boutons pendant qu'une action est en cours

### Sécurité

- [ ] Rate limiting sur les endpoints d'écriture
- [ ] Logs d'audit des actions (qui a fait quoi, quand)

---

## Phase 4 — Création

### Backend

- [ ] `src/app/api/apps/route.ts` — `POST /api/apps` → `paas create`
- [ ] `src/app/api/apps/[name]/validate/route.ts` — `POST` → `paas validate`
- [ ] Validation côté serveur du contrat avant création

### Frontend

- [ ] `src/app/apps/new/page.tsx` — wizard multi-step
- [ ] `src/components/create-app-form.tsx` — formulaire avec 3 étapes
  - [ ] Step 1 : Identity (name, profile, image)
  - [ ] Step 2 : Network (port, host, ingress class)
  - [ ] Step 3 : Resources (CPU, memory, replicas)
- [ ] `src/components/contract-preview.tsx` — preview YAML live pendant la saisie
- [ ] Validation en temps réel (JSON Schema côté client)
- [ ] Message d'erreur clair si le nom d'app existe déjà
- [ ] Bouton "Create & Deploy" qui enchaîne création + deploy
- [ ] Redirect vers l'App Overview après création réussie

---

## Phase 5 — Polish

### Auth

- [ ] Intégration Keycloak OIDC
- [ ] Middleware Next.js de vérification du token
- [ ] Page de login / redirect vers Keycloak
- [ ] Affichage du user connecté dans le header
- [ ] Gestion du logout

### UX

- [ ] Notifications toast (deploy en cours, terminé, erreur)
- [ ] Thème clair/sombre avec toggle persisté (localStorage)
- [ ] Responsive : navigation mobile (hamburger menu)
- [ ] Responsive : tableaux scrollables sur petit écran
- [ ] Search/filter dans la liste des apps
- [ ] Favoris/pinning d'apps
- [ ] Raccourcis clavier (K pour search, R pour refresh)

### Qualité

- [ ] Tests E2E (Playwright) sur les flux principaux
- [ ] Tests d'accessibilité (axe-core)
- [ ] Lighthouse score > 90 (performance, accessibility, best practices)
- [ ] Documentation API (OpenAPI/Swagger auto-généré)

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
