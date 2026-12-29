# Platform Observability

## Rôle
Namespace partagé pour la couche d'observabilité native de plateforme.

## Périmètre visé
- metrics
- dashboards
- logs

## Briques matérialisées
- Prometheus
- Grafana
- Loki
- Promtail

## Cible day 1
- Prometheus
- Grafana
- Loki
- Promtail

## Doctrine
- services internes uniquement à ce stade
- pas d'ingress public par défaut
- montée progressive
- foundation d'abord, workloads ensuite


## Endpoints internes validés
- `prometheus.platform-observability.svc.cluster.local:9090`
- `grafana.platform-observability.svc.cluster.local:3000`
- `loki.platform-observability.svc.cluster.local:3100`


## Contrôles opératoires
- validation standard :
  `bash infra/scripts/deploy/validate-project.sh platform-observability`

## Smokes dédiés
- `infra/scripts/ci/check-platform-observability-prometheus.sh`
- `infra/scripts/ci/check-platform-observability-grafana.sh`
- `infra/scripts/ci/check-platform-observability-loki.sh`

## Intégrations validées
- Grafana datasource `Prometheus`
- Grafana datasource `Loki`
- Promtail -> Loki
- Promtail en `kubernetes_sd_configs`
- labels Loki disponibles : `namespace`, `pod`, `container`, `node`, `job`, `stream`, `filename`

## Notes d'implémentation Promtail
- `Promtail` tourne en `DaemonSet`
- découverte Kubernetes via `kubernetes_sd_configs`
- filtrage node-local via variable d'environnement `HOSTNAME=spec.nodeName`
- `-config.expand-env=true` est requis pour que `regex: ${HOSTNAME}` fonctionne
- policies réseau requises :
  - `Promtail -> kube-api` (`10.43.0.1:443` et `172.28.0.0/24:6443`)
  - `Promtail -> Loki` (`3100/TCP`)
  - `Loki <- Promtail` (`3100/TCP`)
