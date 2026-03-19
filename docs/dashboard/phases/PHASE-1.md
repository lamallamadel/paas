# Phase 1 — Fondation dashboard branchée sur la CLI

## Objectif

Transformer le prototype dashboard en vrai wrapper de la CLI PaaS pour la lecture :

- liste d’apps ;
- détail d’une app ;
- statut live ;
- healthcheck et self-hosting cohérents.

## Livré

- backend dashboard rebranché sur `paas.sh` via `dashboard/src/lib/paas-cli.ts` ;
- `GET /api/apps`, `GET /api/apps/:name` et `GET /api/apps/:name/status` ;
- homepage avec auto-refresh 10s ;
- overview d’application avec statut réel, warnings et ressources live ;
- route `GET /api/health` ;
- alignement dashboard sur le port `3000` et health path `/api/health` ;
- build/lint du dashboard ajoutés à la CI repo.

## Fichiers principaux

- `dashboard/src/lib/types.ts`
- `dashboard/src/lib/contracts.ts`
- `dashboard/src/lib/paas-cli.ts`
- `dashboard/src/app/api/apps/route.ts`
- `dashboard/src/app/api/apps/[name]/route.ts`
- `dashboard/src/app/api/apps/[name]/status/route.ts`
- `dashboard/src/components/apps-list.tsx`
- `dashboard/src/components/app-overview.tsx`
- `dashboard/src/components/app-card.tsx`
- `dashboard/src/components/status-badge.tsx`
- `dashboard/app-contract.yaml`
- `dashboard/package.json`
- `dashboard/Dockerfile`
- `.github/workflows/repo-validation.yml`

## Notes d’implémentation

- Le dashboard garde un fallback léger sur les contrats connus quand une lecture CLI échoue, mais la source principale passe désormais par `paas.sh`.
- Les warnings JSON issus de la phase 0 remontent dans l’UI au lieu d’être perdus.
- La page détail poll toutes les 10 secondes pour refléter l’état live cluster quand il est disponible.

## Vérification recommandée

    npm --prefix dashboard run build
    npm --prefix dashboard run lint
