# K3s Layout

Références:
- `infra/k3s/ARCHITECTURE.md`
- `infra/k3s/ROADMAP.md`

## base
Socle commun K3s / plateforme.

## ops
Composants d'exploitation de la plateforme.
Exemple actuel:
- `headlamp`

## projects
Manifests ou overlays par projet onboardé.

## Règles
- tout projet vit dans son namespace
- aucune ressource projet dans le namespace système
- les policies réseau sont explicites
- l'état réel du repo doit rester aligné avec l'état live utile du cluster
