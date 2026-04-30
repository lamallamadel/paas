# PaaS Dashboard — Roadmap

## Règle de lecture

Cette roadmap décrit la cible progressive du dashboard PaaS.
Chaque phase a des critères de sortie explicites.
Un élément listé ne signifie pas qu'il est implémenté — voir la colonne **Statut**.

---

## Pré-requis (Phase 0)

Avant toute implémentation du dashboard, ces éléments doivent être livrés sur la CLI existante :

| Pré-requis | Raison | Statut |
|---|---|---|
| Ajouter `--output json` à `paas.sh` | Le backend doit parser du JSON structuré, pas du texte libre | done |
| Documenter les codes de sortie CLI | Le backend doit distinguer erreur vs succès vs avertissement | done |
| Stabiliser le format de `paas ps` et `paas info` | Contrat d'interface entre CLI et API | done |
| `--output json` pour toutes les commandes action (deploy, rm, restart, etc.) | Le dashboard a besoin de réponses structurées pour toutes les opérations | done |

---

## Phase 1 — Fondation (lecture seule)

**Objectif** : voir l'état de la plateforme dans un navigateur.

| Livrable | Description |
|---|---|
| Backend API (3 routes) | `GET /api/apps`, `GET /api/apps/:name`, `GET /api/apps/:name/status` |
| Frontend : App List | Page d'accueil listant toutes les applications |
| Frontend : App Overview | Page de détail d'une application (info + status live) |
| Dockerfile | Image container du dashboard |
| Contrat PaaS | `app-contract.yaml` pour le dashboard lui-même |
| CI | Build + lint + test du dashboard dans le workflow existant |

**Critères de sortie** :
- Le dashboard est accessible via `dashboard.dev.local`
- On voit les 3 apps existantes (pilot, ghost-registry, ghost-deployments) avec leur état live
- Le dashboard se déploie via `paas deploy`

**Statut** : done

---

## Phase 2 — Observabilité (logs + events)

**Objectif** : remplacer le terminal pour le debugging basique.

| Livrable | Description |
|---|---|
| WebSocket logs | Streaming temps réel (`paas logs --follow`) |
| Logs previous | Logs du conteneur précédent |
| Events viewer | Events K8s du namespace de l'app |
| Manifests viewer | Visualisation YAML colorée des manifests rendus |

**Critères de sortie** :
- On peut suivre les logs en temps réel depuis le navigateur
- On peut voir les events K8s et les manifests générés
- L'expérience est comparable à `heroku logs --tail`

**Statut** : done

---

## Phase 3 — Actions (écriture)

**Objectif** : agir sur les apps sans terminal.

| Livrable | Description |
|---|---|
| Bouton Deploy | Render + apply du contrat avec feedback |
| Bouton Restart | Rollout restart avec suivi du rollout |
| Bouton Delete | Suppression avec confirmation modale |
| Diff viewer | Diff contrat local vs état cluster avant deploy |
| Doctor | Health check complet de l'app (contrat, render, kustomize, cluster) |

**Critères de sortie** :
- On peut restart une app depuis l'UI
- On peut voir le diff avant de déployer
- On peut supprimer une app avec confirmation
- Le doctor affiche un diagnostic clair (OK / WARN / ERROR)

**Statut** : done

---

## Phase 4 — Création (wizard)

**Objectif** : onboarder une nouvelle app sans écrire de YAML.

| Livrable | Description |
|---|---|
| Formulaire multi-step | 3 étapes : Identity, Network, Resources |
| Preview YAML live | Le contrat YAML se construit en temps réel |
| Validation live | Validation JSON Schema pendant la saisie |
| Choix de profil | `default` ou `nginx` |
| Deploy après création | Création + deploy en un flux |

**Critères de sortie** :
- On peut créer et déployer une nouvelle app entièrement depuis le navigateur
- La validation empêche la soumission de contrats invalides
- L'expérience est comparable à `heroku create`

**Statut** : done

---

## Phase 5 — Polish

**Objectif** : expérience utilisateur Heroku-grade.

| Livrable | Description | Statut |
|---|---|---|
| Notifications temps réel | Toasts pour deploy en cours, terminé, erreur | done |
| Thème clair/sombre | Toggle de thème persisté | done |
| Responsive mobile | Navigation et lecture sur mobile | done |
| Auth Keycloak | Intégration OIDC avec le Keycloak de `platform-shared` | done |
| RBAC | Contrôle d'accès par rôle (admin, operator, auditor, viewer) | done |
| Search / filter | Filtrer les apps par nom, namespace, état | done |
| Tests unitaires | Vitest — RBAC, validation, control-plane client, action-guard | done |
| Tests E2E | Playwright — scaffold health, app-list, app-detail | done |
| Favoris / pinning | Épingler des apps en haut de la liste | planned |
| Raccourcis clavier | K pour search, R pour refresh | planned |
| Tests d'accessibilité | axe-core | planned |
| Documentation API | `control-plane/openapi.yaml` aligné sur `server.py` pour la surface de routes | done |

**Critères de sortie** :
- L'accès au dashboard est protégé par auth Keycloak
- L'UI est utilisable sur mobile
- L'UX est fluide et cohérente

**Statut** : in progress — dashboard web/control-plane/RBAC tranche validée ; le projet global garde des dettes structurelles

---

## Phase 6 — Projects

**Objectif** : faire du Projet le concept de premier ordre, regroupant apps, services, et infrastructure.

| Livrable | Description | Statut |
|---|---|---|
| Project contract schema | `project-contract.schema.json` — schéma de définition de projet | done |
| Project renderers | Renderers Python pour namespace, quotas, limits, netpol, services (postgres/redis/minio/nats), telemetry | done |
| CLI `paas project` | Groupe de commandes projet (create, list, info, validate, render, deploy, status, doctor, diff, events, rm) | done |
| Dashboard API routes | 7 routes API `/api/projects/...` (list, info, status, deploy, doctor, diff, events) | done |
| Dashboard frontend | Pages projet (liste, overview, apps, services, status, events, diff, doctor) + navigation | done |
| Contract migration | Contracts projet pour pilot, ghost, dashboard — `apply-project.sh` accepte `.project.yaml` | done |

**Critères de sortie** :
- Le CLI `paas project` fonctionne pour toutes les opérations
- Le dashboard affiche les projets avec navigation complète
- Les contracts existants (pilot, ghost) sont migrés vers `project.yaml`
- `apply-project.sh` et `reconcile-dev.sh` supportent les deux modes (legacy kustomize + contract)

**Statut** : done

---

## Estimation d'effort

| Phase | Composants touchés | Complexité | Statut |
|---|---|---|---|
| Phase 0 — Pré-requis | `paas.sh` + `paas_json.py` (ajout `--output json` pour 18 commandes) | Faible | done |
| Phase 1 — Lecture | Backend (3 routes), Frontend (2 pages), Docker | Faible | done |
| Phase 2 — Logs | WebSocket server, Log viewer, Events viewer | Moyenne | done |
| Phase 3 — Actions | Backend (5 routes), UI boutons + confirmations | Faible | done |
| Phase 4 — Wizard | Formulaire multi-step, validation live, YAML preview | Moyenne | done |
| Phase 5 — Polish | Auth, notifications, responsive, thème, tests | Moyenne | in progress |
| Phase 6 — Projects | Schema, renderers, CLI, API, frontend, migration | Élevée | done |

---

## Risques et mitigations

| Risque | Impact | Probabilité | Mitigation |
|---|---|---|---|
| Wrapper CLI fragile (parsing stdout) | Les changements CLI cassent l'API | ~~Haute~~ Basse | Résolu : `--output json` sur toutes les commandes |
| Permissions cluster trop larges | Faille de sécurité | Moyenne | RBAC strict pour le ServiceAccount + RBAC dashboard |
| Dashboard devient un SPOF | Plus d'accès au PaaS si le dashboard tombe | Faible | La CLI reste en fallback permanent |
| Complexité prématurée | Surcharge de développement | Moyenne | Livraison par phases, Phase 1 read-only |
| Dérive contrat CLI ↔ API | L'API et la CLI divergent | ~~Moyenne~~ Basse | Tests unitaires Vitest + contrat d'interface JSON |

---

## Documents liés

- [README.md](README.md) — Vision, architecture, wireframes
- [DASHBOARD-CHECKLIST.md](DASHBOARD-CHECKLIST.md) — Tâches concrètes par phase
- [ADR-0002](../architecture/ADR-0002-paas-dashboard-plan.md) — Décision architecturale

## Alignement architecture
- ADR-0003 formalise Keycloak comme identité fédérale du control plane.
- ADR-0004 formalise le RBAC plateforme et la gouvernance des actions du dashboard.
