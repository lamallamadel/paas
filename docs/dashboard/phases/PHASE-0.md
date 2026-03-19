# Phase 0 — Contrats JSON CLI

## Objectif

Rendre `infra/scripts/paas/paas.sh` exploitable proprement par le backend du dashboard avec :

- des sorties JSON stables ;
- des codes de sortie prédictibles ;
- une vérification CI dédiée.

## Livré

- sorties JSON structurées pour `ps`, `info`, `status`, `events`, `doctor` et `diff` ;
- convention de codes de sortie `0 = OK`, `1 = erreur`, `2 = warning / mode partiel` ;
- documentation de `--output json` dans `infra/platform-contract/README.md` ;
- script CI `infra/scripts/ci/check-paas-json.sh` ;
- intégration du check dans `.github/workflows/repo-validation.yml`.

## Fichiers principaux

- `infra/scripts/paas/paas.sh`
- `infra/scripts/paas/paas_json.py`
- `infra/scripts/ci/check-paas-json.sh`
- `infra/platform-contract/README.md`
- `.github/workflows/repo-validation.yml`

## Notes d’implémentation

- La sérialisation JSON complexe est déplacée dans `paas_json.py` pour éviter une logique trop fragile en bash.
- Les commandes cluster-dépendantes continuent de renvoyer du JSON même si le kubeconfig est absent ou si le cluster est injoignable ; dans ce cas elles sortent avec le code `2`.
- Cette phase prépare directement la phase 1, où le dashboard passe d’une lecture filesystem à un vrai wrapper autour de la CLI.

## Vérification recommandée

    bash infra/scripts/ci/check-paas-json.sh
