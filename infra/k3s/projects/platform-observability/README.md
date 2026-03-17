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

## Cible day 1
- Prometheus
- Grafana
- Loki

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
