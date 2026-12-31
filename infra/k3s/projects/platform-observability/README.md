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
- Alloy
- kube-state-metrics (état des services, pour les alertes)
- Alertmanager, en staging seulement (`docs/operations/ALERTS.md`)

## Cible day 1
- Prometheus
- Grafana
- Loki
- Alloy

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
- Alloy -> Loki
- Alloy en `kubernetes_sd_configs`
- labels Loki disponibles : `namespace`, `pod`, `container`, `node`, `stream`

## Notes d'implémentation Alloy
- `Alloy` tourne en `DaemonSet`
- découverte Kubernetes via `kubernetes_sd_configs`
- chaque collecteur ne découvre que les pods de son nœud (`NODE_NAME=spec.nodeName`)
- il remplace Promtail, que Grafana ne maintient plus
- policies réseau requises :
  - `Alloy -> kube-api` (`10.43.0.1:443` et `172.28.0.0/24:6443`)
  - `Alloy -> Loki` (`3100/TCP`)
  - `Loki <- Alloy` (`3100/TCP`)

## Mesures et conservation
- Prometheus lit la consommation des conteneurs auprès du kubelet de chaque nœud (`10250/TCP`) ; il ne garde que ce que le dashboard affiche
- mesures : 15 jours ou 4 Go ; logs : 7 jours
- ces données ne sont pas sauvegardées : elles se reconstruisent
- en staging, Grafana n'est pas déployé : le dashboard est la seule interface
