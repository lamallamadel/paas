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
