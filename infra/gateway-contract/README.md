# Gateway Contract (dev)

Objectif :
décrire une brique gateway/policy de type Traefik Middleware sans la confondre avec un workload applicatif.

Ce contrat couvre actuellement :
- `namespace`
- `middlewares`
- `chains`

Il sert à :
- formaliser les middlewares edge
- préparer validation / rendering dédiés
- garder séparés :
  - runtime applicatif
  - policy ingress / edge
