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
| Ajouter `--output json` à `paas.sh` | Le backend doit parser du JSON structuré, pas du texte libre | planned |
| Documenter les codes de sortie CLI | Le backend doit distinguer erreur vs succès vs avertissement | planned |
| Stabiliser le format de `paas ps` et `paas info` | Contrat d'interface entre CLI et API | planned |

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
| CI | Build + lint du dashboard dans le workflow existant |

**Critères de sortie** :
- Le dashboard est accessible via `dashboard.dev.local`
- On voit les 3 apps existantes (pilot, ghost-registry, ghost-deployments) avec leur état live
- Le dashboard se déploie via `paas deploy`

**Statut** : planned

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

**Statut** : planned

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

**Statut** : planned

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

**Statut** : planned

---

## Phase 5 — Polish

**Objectif** : expérience utilisateur Heroku-grade.

| Livrable | Description |
|---|---|
| Notifications temps réel | Toasts pour deploy en cours, terminé, erreur |
| Thème clair/sombre | Toggle de thème persisté |
| Responsive mobile | Navigation et lecture sur mobile |
| Auth Keycloak | Intégration OIDC avec le Keycloak de `platform-shared` |
| Favoris / pinning | Épingler des apps en haut de la liste |
| Search / filter | Filtrer les apps par nom, namespace, état |

**Critères de sortie** :
- L'accès au dashboard est protégé par auth Keycloak
- L'UI est utilisable sur mobile
- L'UX est fluide et cohérente

**Statut** : planned

---

## Estimation d'effort

| Phase | Composants touchés | Complexité |
|---|---|---|
| Phase 0 — Pré-requis | `paas.sh` (ajout `--output json`) | Faible |
| Phase 1 — Lecture | Backend (3 routes), Frontend (2 pages), Docker | Faible |
| Phase 2 — Logs | WebSocket server, Log viewer, Events viewer | Moyenne |
| Phase 3 — Actions | Backend (4 routes), UI boutons + confirmations | Faible |
| Phase 4 — Wizard | Formulaire multi-step, validation live, YAML preview | Moyenne |
| Phase 5 — Polish | Auth, notifications, responsive, thème | Moyenne |

---

## Risques et mitigations

| Risque | Impact | Probabilité | Mitigation |
|---|---|---|---|
| Wrapper CLI fragile (parsing stdout) | Les changements CLI cassent l'API | Haute si pas de `--json` | Phase 0 : ajouter `--output json` |
| Permissions cluster trop larges | Faille de sécurité | Moyenne | RBAC strict pour le ServiceAccount |
| Dashboard devient un SPOF | Plus d'accès au PaaS si le dashboard tombe | Faible | La CLI reste en fallback permanent |
| Complexité prématurée | Surcharge de développement | Moyenne | Livraison par phases, Phase 1 read-only |
| Dérive contrat CLI ↔ API | L'API et la CLI divergent | Moyenne | Tests d'intégration, contrat d'interface |

---

## Documents liés

- [README.md](README.md) — Vision, architecture, wireframes
- [DASHBOARD-CHECKLIST.md](DASHBOARD-CHECKLIST.md) — Tâches concrètes par phase
- [ADR-0002](../architecture/ADR-0002-paas-dashboard-plan.md) — Décision architecturale

## Alignement architecture
- ADR-0003 formalise Keycloak comme identité fédérale du control plane.
- ADR-0004 formalise le RBAC plateforme et la gouvernance des actions du dashboard.
