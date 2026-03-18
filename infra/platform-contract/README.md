# Platform App Contract (dev)

Objectif :
décrire une application avec un contrat simple, puis rendre/valider un workload standardisé sans réécrire à la main tous les manifests.

## Champs minimaux visés

- `name`
- `namespace`
- `image`
- `port`
- `healthPath`
- `configMapName` (optionnel)
- `secretName` (optionnel)
- `serviceAccountName` (optionnel)
- `imagePullSecretName` (optionnel)
- `replicas`
- `pvcMounts` (optionnel)
  - chaque entrée contient `name`, `claimName`, `mountPath`
- `service.port` (optionnel, défaut dérivé)
- `ingress.host` (optionnel)
- `ingress.className` (optionnel)
- `ingress.middleware` (optionnel)

## Première étape

Cette V0 ne déploie rien.
Elle sert à :
- formaliser le contrat
- valider sa structure
- préparer un renderer ensuite
