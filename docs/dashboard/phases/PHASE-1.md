# Phase 1 — Fondation dashboard lecture

## Objectif

Transformer le prototype dashboard en interface de lecture structurée pour les applications PaaS :

- liste d’apps ;
- détail d’une app ;
- statut live ;
- healthcheck et self-hosting cohérents.

## Livré historiquement

- premières routes dashboard de lecture ;
- `GET /api/apps`, `GET /api/apps/:name` et `GET /api/apps/:name/status` ;
- homepage avec auto-refresh 10s ;
- overview d’application avec statut réel, warnings et ressources live ;
- route `GET /api/health` ;
- alignement dashboard sur le port `3000` et health path `/api/health` ;
- build/lint du dashboard ajoutés à la CI repo.

## État actuel

Cette phase était initialement branchée sur la CLI legacy. Le dashboard web a ensuite convergé vers le control-plane :

- les routes API dashboard doivent passer par le client control-plane ;
- le dashboard web ne doit pas exécuter `paas.sh`, `kubectl` ou accéder à `/platform` ;
- les scripts legacy restent contenus côté control-plane/runtime adapters.

## Fichiers principaux actuels

- `dashboard/src/lib/types.ts`
- `dashboard/src/lib/control-plane-client.ts`
- `dashboard/src/lib/require-identity.ts`
- `dashboard/src/lib/action-guard.ts`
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

- Les routes dashboard doivent échouer proprement si le control-plane est indisponible, au lieu de réactiver un fallback shell côté dashboard.
- Les warnings JSON issus de la phase 0 remontent dans l’UI au lieu d’être perdus.
- La page détail poll toutes les 10 secondes pour refléter l’état live cluster quand il est disponible.

## Vérification recommandée

    npm --prefix dashboard run build
    npm --prefix dashboard run lint
