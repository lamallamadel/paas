# Headlamp — ops admin UI

Statut:
- composant ops du projet `paas`
- source de vérité repo: `infra/k3s/ops/headlamp/manifests`
- cluster actuellement en service
- ne pas relancer `helm upgrade` sur ce composant

Notes d'exploitation:
- Headlamp a été stabilisé via manifests contrôlés
- le chart Helm amont a rendu un arg `-session-ttl` incompatible avec le binaire utilisé
- une migration Helm -> manifests propre sera traitée dans une opération dédiée
