#!/usr/bin/env bash
set -euo pipefail

: "${KUBECONFIG:?No cluster selected, set KUBECONFIG to its kubeconfig file}"
NS="platform-shared"

AUTH_POD="$(kubectl --kubeconfig "$KUBECONFIG" -n "$NS" get pod -l app.kubernetes.io/name=auth -o jsonpath='{.items[0].metadata.name}')"
POSTGRES_POD="$(kubectl --kubeconfig "$KUBECONFIG" -n "$NS" get pod -l app.kubernetes.io/name=postgres -o jsonpath='{.items[0].metadata.name}')"
REDIS_POD="$(kubectl --kubeconfig "$KUBECONFIG" -n "$NS" get pod -l app.kubernetes.io/name=redis -o jsonpath='{.items[0].metadata.name}')"

echo "==> platform-shared smoke (exec-based)"

echo "--- redis local"
kubectl --kubeconfig "$KUBECONFIG" -n "$NS" exec "$REDIS_POD" -- sh -lc '
  redis-cli ping
' | grep -q '^PONG$'

echo "--- redis service tcp"
kubectl --kubeconfig "$KUBECONFIG" -n "$NS" exec "$AUTH_POD" -- sh -lc '
  (echo >/dev/tcp/redis.platform-shared.svc.cluster.local/6379) >/dev/null 2>&1 && echo OK || exit 1
' | grep -q '^OK$'

echo "--- postgres"
POSTGRES_PASSWORD="$(kubectl --kubeconfig "$KUBECONFIG" -n "$NS" get secret postgres-secret -o jsonpath='{.data.POSTGRES_PASSWORD}' | base64 -d)"
kubectl --kubeconfig "$KUBECONFIG" -n "$NS" exec "$POSTGRES_POD" -- env PGPASSWORD="$POSTGRES_PASSWORD" sh -lc '
  psql -h postgres.platform-shared.svc.cluster.local -U app -d app -tAc "select 1"
' | tr -d "[:space:]" | grep -q '^1$'

echo "--- object-storage api tcp"
kubectl --kubeconfig "$KUBECONFIG" -n "$NS" exec "$AUTH_POD" -- sh -lc '
  (echo >/dev/tcp/object-storage.platform-shared.svc.cluster.local/9000) >/dev/null 2>&1 && echo OK || exit 1
' | grep -q '^OK$'

echo "--- auth health tcp"
kubectl --kubeconfig "$KUBECONFIG" -n "$NS" exec "$AUTH_POD" -- sh -lc '
  (echo >/dev/tcp/127.0.0.1/9000) >/dev/null 2>&1 && echo OK || exit 1
' | grep -q '^OK$'

echo "--- event-bus client tcp"
kubectl --kubeconfig "$KUBECONFIG" -n "$NS" exec "$AUTH_POD" -- sh -lc '
  (echo >/dev/tcp/event-bus.platform-shared.svc.cluster.local/4222) >/dev/null 2>&1 && echo OK || exit 1
' | grep -q '^OK$'

echo "--- event-bus monitor tcp"
kubectl --kubeconfig "$KUBECONFIG" -n "$NS" exec "$AUTH_POD" -- sh -lc '
  (echo >/dev/tcp/event-bus.platform-shared.svc.cluster.local/8222) >/dev/null 2>&1 && echo OK || exit 1
' | grep -q '^OK$'

echo "platform-shared smoke OK"
