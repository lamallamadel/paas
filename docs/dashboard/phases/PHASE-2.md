# Phase 2 — Observabilité

## Objectif

Fournir depuis le dashboard les briques de debug basique qui évitent de repasser au terminal :

- logs live ;
- logs previous ;
- events K8s ;
- manifests rendus lisibles et exportables.

## Livré

- route `GET /api/apps/:name/events` ;
- route `GET /api/apps/:name/logs` avec :
  - mode streaming live ;
  - mode previous en lecture ponctuelle ;
- page `Logs` ;
- page `Events` avec refresh 15s ;
- viewer YAML enrichi :
  - navigation fichier par fichier ;
  - copie ;
  - téléchargement ;
  - coloration légère des clés/valeurs.

## Fichiers principaux

- `dashboard/src/app/api/apps/[name]/events/route.ts`
- `dashboard/src/app/api/apps/[name]/logs/route.ts`
- `dashboard/src/app/apps/[name]/logs/page.tsx`
- `dashboard/src/app/apps/[name]/events/page.tsx`
- `dashboard/src/components/log-viewer.tsx`
- `dashboard/src/components/yaml-viewer.tsx`
- `dashboard/src/app/apps/[name]/manifests/page.tsx`
- `dashboard/src/components/app-overview.tsx`

## Notes d’implémentation

- Le flux live est implémenté en streaming HTTP événementiel pour rester compatible avec l’App Router Next.js tout en gardant un comportement temps réel côté navigateur.
- Les onglets `Overview / Logs / Events / Manifests` sont maintenant cohérents entre les vues de debug.
- Le viewer de manifests reste volontairement simple mais devient assez riche pour l’inspection locale et l’export.

## Vérification recommandée

    npm --prefix dashboard run build
    npm --prefix dashboard run lint
