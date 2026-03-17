# External Prerequisites — platform-observability

## Current reading from manifests

Les manifests du projet matérialisent déjà dans ce dossier :

- Prometheus
- Grafana
- Loki
- Promtail
- PersistentVolumeClaims
- RBAC cluster pour Promtail
- NetworkPolicies dédiées

## Known external prerequisites

### Cluster access for Promtail discovery
`Promtail` dépend de l’API Kubernetes pour la découverte via `kubernetes_sd_configs`.

Conséquence :
- le cluster doit exposer une API Kubernetes joignable depuis le namespace `platform-observability`
- les politiques réseau doivent autoriser `Promtail -> kube-api`

### Node-level log availability
`Promtail` collecte les logs des nœuds via son déploiement en `DaemonSet`.

Conséquence :
- le cluster doit fournir les chemins de logs attendus par le déploiement
- le scheduling DaemonSet doit rester compatible avec les nœuds workers réellement présents

### Storage class / PVC provisioning
`Prometheus`, `Grafana` et `Loki` dépendent de volumes persistants.

Conséquence :
- le cluster doit disposer d’une stratégie PVC / StorageClass compatible
- la persistance doit être opérationnelle pour conserver métriques, dashboards et logs

## Current status
Projet implémenté côté repo et validé côté runtime dev.

Les dépendances externes manuelles restantes sont principalement :
- accessibilité API Kubernetes pour `Promtail`
- provisioning PVC / stockage persistant
- compatibilité cluster avec la collecte node-level des logs
