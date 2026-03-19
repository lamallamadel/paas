# Phase 4 — Création via wizard

## Objectif

Permettre de créer un contrat applicatif directement depuis le navigateur, avec :

- un wizard multi-step ;
- une preview YAML ;
- une validation live ;
- un flux create + deploy.

## Livré

- wizard en 3 étapes :
  - Identity
  - Network
  - Resources
- preview YAML factorisée dans `contract-preview.tsx` ;
- validation live via `POST /api/contracts/validate` ;
- extension de `paas.sh create` pour :
  - `--replicas`
  - `--cpu-request`
  - `--cpu-limit`
  - `--memory-request`
  - `--memory-limit`
- `POST /api/apps` capable de :
  - créer seulement ;
  - créer puis tenter un déploiement dans le même flux.

## Fichiers principaux

- `infra/scripts/paas/paas.sh`
- `dashboard/src/lib/contract-draft.ts`
- `dashboard/src/app/api/contracts/validate/route.ts`
- `dashboard/src/app/api/apps/route.ts`
- `dashboard/src/components/create-app-form.tsx`
- `dashboard/src/components/contract-preview.tsx`

## Notes d’implémentation

- La validation live repose sur un contrat temporaire rendu côté serveur puis validé avec le même validateur Python que la CLI.
- Le flux `Create & Deploy` reste utilisable hors cluster : si le deploy échoue après création, l’API renvoie un succès partiel avec warning au lieu de masquer le contrat créé.
- Le preview YAML et le backend de validation partagent le même générateur `contract-draft.ts`.

## Vérification recommandée

    bash -n infra/scripts/paas/paas.sh
    bash infra/scripts/ci/check-paas-json.sh
    npm --prefix dashboard run build
    npm --prefix dashboard run lint
