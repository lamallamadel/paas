# ADR-0002 — Dashboard PaaS UI/UX (style Heroku)

## Statut
Remplacé par ADR-0013. Le dashboard décrit ici a été livré, mais il passe maintenant par le control plane et non plus par la CLI.

## Contexte

Le repo dispose d'une CLI PaaS fonctionnelle (`infra/scripts/paas/paas.sh`) qui couvre le cycle de vie complet d'une application : create, validate, render, deploy, status, logs, restart, info, rm, doctor, diff, exec, describe, events, ps, url, open.

Le contrat applicatif (`app-contract.schema.json`) et le contrat gateway (`gateway-contract.schema.json`) formalisent toute la donnée nécessaire.

Il faut exposer ces capacités dans une interface web self-hosted, style Heroku Dashboard, pour rendre la plateforme accessible sans terminal.

## Décision

Nous retenons un dashboard web :

- **self-hosted** sur la plateforme elle-même (déployé via `paas deploy`)
- **wrapper** autour de la CLI existante (pas de réimplémentation)
- **Next.js + React + Tailwind + shadcn/ui** côté frontend
- **Node.js** côté backend (API Routes Next.js)
- **WebSocket** pour le streaming de logs
- **Livraison progressive** en 5 phases (lecture → logs → actions → création → polish)

## Choix structurants

| Choix | Raison |
|---|---|
| Wrapper CLI, pas réimplémentation | La CLI reste la source of truth, évite la duplication |
| Next.js unifié (front + API) | Un seul process, déploiement simple |
| Tailwind + shadcn/ui | Design moderne, prototypage rapide |
| Node.js | Cohérent avec les workloads Ghost existants |
| WebSocket | Indispensable pour `paas logs --follow` |

## Alternatives rejetées

| Alternative | Raison |
|---|---|
| Go + HTMX | Moins riche en UX, moins cohérent avec la stack |
| Python Flask | Moins naturel pour WebSocket et UI moderne |
| Kubernetes Dashboard custom | Trop généraliste, le contrat applicatif est le bon niveau d'abstraction |

## Conséquences

### Positives
- Plateforme accessible sans terminal
- Onboarding simplifié pour les non-devops
- Cohérence avec la stack existante (Node.js, SQLite)
- La CLI reste en fallback permanent

### Négatives
- Surface d'attaque supplémentaire (auth, permissions)
- Dépendance au format de sortie de la CLI (mitigé par `--output json`)
- Maintenance d'un composant applicatif en plus

## Pré-requis

1. Ajouter `--output json` à `paas.sh`
2. Documenter les codes de sortie CLI
3. Stabiliser le format de `paas ps` et `paas info`

## Documentation détaillée

Le plan est décomposé en trois documents :

| Document | Contenu |
|---|---|
| [`docs/dashboard/README.md`](../dashboard/README.md) | Vision, architecture, wireframes, API, structure, modèle de données |
| [`docs/dashboard/DASHBOARD-ROADMAP.md`](../dashboard/DASHBOARD-ROADMAP.md) | Phases de livraison, critères de sortie, estimation, risques |
| [`docs/dashboard/DASHBOARD-CHECKLIST.md`](../dashboard/DASHBOARD-CHECKLIST.md) | Tâches concrètes et actionables par phase |

## Références
- `infra/scripts/paas/paas.sh` — CLI PaaS existante
- `infra/platform-contract/app-contract.schema.json` — Schéma du contrat applicatif
- `infra/gateway-contract/gateway-contract.schema.json` — Schéma du contrat gateway
- `docs/architecture/PLATFORM-BLUEPRINT.md` — Blueprint plateforme
- `docs/architecture/PLATFORM-ROADMAP.md` — Roadmap plateforme
