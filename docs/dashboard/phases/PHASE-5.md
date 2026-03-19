# Phase 5 — Polish, auth et ergonomie

## Objectif

Amener le dashboard vers une expérience plus proche d’un vrai produit interne :

- auth Keycloak prête ;
- thème persistant ;
- shell responsive ;
- toasts ;
- recherche/filtre ;
- favoris.

## Livré

- intégration Auth.js / Keycloak :
  - config auth dédiée ;
  - route `/api/auth/[...nextauth]` ;
  - middleware de protection quand les variables d’environnement sont présentes ;
  - page `/login` ;
- header enrichi avec :
  - statut auth ;
  - bouton login/logout ;
  - toggle thème ;
  - navigation mobile avec menu ;
- thème clair/sombre persistant via `localStorage` ;
- toasts globaux client ;
- recherche instantanée sur la liste d’apps ;
- filtre par statut ;
- pinning/favoris persistants via `localStorage` ;
- raccourcis clavier `K` pour focus la recherche et `R` pour recharger.

## Fichiers principaux

- `dashboard/package.json`
- `dashboard/src/lib/auth-enabled.ts`
- `dashboard/src/lib/auth.ts`
- `dashboard/src/app/api/auth/[...nextauth]/route.ts`
- `dashboard/src/middleware.ts`
- `dashboard/src/app/login/page.tsx`
- `dashboard/src/components/providers.tsx`
- `dashboard/src/components/theme-provider.tsx`
- `dashboard/src/components/theme-toggle.tsx`
- `dashboard/src/components/toast-provider.tsx`
- `dashboard/src/components/auth-status.tsx`
- `dashboard/src/components/header-shell.tsx`
- `dashboard/src/app/layout.tsx`
- `dashboard/src/app/globals.css`
- `dashboard/src/components/apps-list.tsx`
- `dashboard/src/components/app-card.tsx`
- `dashboard/src/components/app-actions.tsx`
- `dashboard/src/components/create-app-form.tsx`

## Notes d’implémentation

- L’auth est activée automatiquement quand les variables Keycloak/NextAuth sont présentes ; sinon le dashboard reste utilisable en mode local avec bannière explicite.
- Le middleware évite de bloquer les endpoints publics minimaux (`/api/health`, `/api/auth`, assets Next.js, `/login`).
- Les favoris et le thème restent purement client-side pour un rendu immédiat en usage local.

## Vérification recommandée

    npm --prefix dashboard run build
    npm --prefix dashboard run lint
    bash infra/scripts/ci/check-paas-json.sh
