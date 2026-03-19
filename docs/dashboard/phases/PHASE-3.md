# Phase 3 — Actions d’écriture

## Objectif

Permettre d’agir sur les apps depuis le dashboard sans repasser par le terminal :

- deploy ;
- restart ;
- delete ;
- diff ;
- doctor.

## Livré

- endpoints d’action :
  - `POST /api/apps/:name/deploy`
  - `POST /api/apps/:name/restart`
  - `DELETE /api/apps/:name`
- endpoints de lecture pour l’aide à la décision :
  - `GET /api/apps/:name/diff`
  - `GET /api/apps/:name/doctor`
- garde-fou rate limiting simple côté serveur ;
- audit trail JSONL dans `.paas/audit/dashboard-actions.log` ;
- panneau `Quick actions` dans l’overview ;
- pages `Diff` et `Doctor`.

## Fichiers principaux

- `dashboard/src/lib/paas-cli.ts`
- `dashboard/src/lib/action-guard.ts`
- `dashboard/src/app/api/apps/[name]/deploy/route.ts`
- `dashboard/src/app/api/apps/[name]/restart/route.ts`
- `dashboard/src/app/api/apps/[name]/diff/route.ts`
- `dashboard/src/app/api/apps/[name]/doctor/route.ts`
- `dashboard/src/app/api/apps/[name]/route.ts`
- `dashboard/src/components/app-actions.tsx`
- `dashboard/src/app/apps/[name]/diff/page.tsx`
- `dashboard/src/app/apps/[name]/doctor/page.tsx`
- `dashboard/src/components/app-overview.tsx`

## Notes d’implémentation

- Le `doctor` dashboard repose désormais sur le `doctor --output json` de la CLI au lieu d’une logique parallèle.
- Les actions d’écriture partagent la même stratégie : rate limit → audit → exécution CLI → réponse JSON.
- La suppression demande une confirmation explicite par le nom de l’app avant l’appel `DELETE`.

## Vérification recommandée

    npm --prefix dashboard run build
    npm --prefix dashboard run lint
