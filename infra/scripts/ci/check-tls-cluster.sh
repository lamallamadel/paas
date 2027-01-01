#!/usr/bin/env bash
# On a throwaway dev cluster: an app gets its certificate the way it does in staging, from Pebble,
# the test server of Let's Encrypt. Changes the web entry of the cluster to HTTPS.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
source infra/scripts/deploy/environment.sh
require_environment "${KUBECONFIG:?}"
[[ "$PAAS_ENV" == dev ]] || { echo "ERROR: only for the dev cluster" >&2; exit 1; }

DOMAIN=tls.test
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
bash infra/scripts/bootstrap/install-cert-manager.sh | tail -1

echo "==> Names of $DOMAIN lead to Traefik, inside the cluster only"
entry="$(kubectl -n kube-system get service traefik -o jsonpath='{.spec.clusterIP}')"
kubectl apply -f - <<YAML
apiVersion: v1
kind: ConfigMap
metadata: {name: coredns-custom, namespace: kube-system}
data:
  test.server: |
    $DOMAIN:53 {
      template IN A {
        answer "{{ .Name }} 5 IN A $entry"
      }
      template IN AAAA {
        rcode NOERROR
      }
    }
---
apiVersion: v1
kind: Namespace
metadata: {name: pebble}
---
apiVersion: v1
kind: ConfigMap
metadata: {name: pebble, namespace: pebble}
data:
  config.json: |
    {"pebble": {"listenAddress": "0.0.0.0:14000", "managementListenAddress": "0.0.0.0:15000",
      "certificate": "/tls/tls.crt", "privateKey": "/tls/tls.key", "httpPort": 80, "tlsPort": 443}}
---
apiVersion: v1
kind: Service
metadata: {name: pebble, namespace: pebble}
spec:
  selector: {app: pebble}
  ports: [{name: acme, port: 14000}, {name: management, port: 15000}]
---
apiVersion: apps/v1
kind: Deployment
metadata: {name: pebble, namespace: pebble}
spec:
  selector: {matchLabels: {app: pebble}}
  template:
    metadata: {labels: {app: pebble}}
    spec:
      containers:
        - name: pebble
          image: ghcr.io/letsencrypt/pebble:2.10.3
          args: [-config, /config/config.json]
          env: [{name: PEBBLE_VA_NOSLEEP, value: "1"}]
          volumeMounts: [{name: config, mountPath: /config}, {name: tls, mountPath: /tls}]
      volumes: [{name: config, configMap: {name: pebble}}, {name: tls, secret: {secretName: pebble}}]
YAML
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=pebble -keyout "$WORK/key" -out "$WORK/crt" 2>/dev/null
kubectl -n pebble create secret tls pebble --cert="$WORK/crt" --key="$WORK/key" --dry-run=client -o yaml | kubectl apply -f -
kubectl -n kube-system rollout restart deployment coredns
kubectl -n kube-system rollout status deployment coredns --timeout=60s
kubectl -n pebble rollout status deployment pebble --timeout=90s

echo "==> Same configuration as staging, with the test server"
kubectl kustomize infra/k3s/environments/staging/platform-certificates | python3 -c '
import sys, yaml
for doc in yaml.safe_load_all(sys.stdin):
    if doc["kind"] == "ClusterIssuer":
        doc["spec"]["acme"].update(server="https://pebble.pebble.svc.cluster.local:14000/dir", skipTLSVerify=True)
    print("---")
    print(yaml.safe_dump(doc))' | kubectl apply --server-side --force-conflicts -f -
kubectl wait --for=condition=Ready clusterissuer/letsencrypt --timeout=60s

echo "==> An app asks for its certificate"
cat > "$WORK/tls-check.app.yaml" <<YAML
name: tls-check
namespace: project-tls
image: nginxinc/nginx-unprivileged:1.27-alpine
port: 8080
healthPath: /
ingress: {host: tls-check.$DOMAIN}
YAML
PAAS_DOMAIN="$DOMAIN" PAAS_TLS_ISSUER=letsencrypt bash infra/scripts/paas/paas.sh deploy "$WORK/tls-check.app.yaml" "$KUBECONFIG" | tail -4
for _ in $(seq 30); do
  kubectl -n project-tls get certificate tls-check-tls >/dev/null 2>&1 && break
  sleep 1
done
kubectl -n project-tls wait --for=condition=Ready certificate/tls-check-tls --timeout=150s || {
  kubectl -n project-tls describe certificaterequest,order,challenge | grep -A12 -E '^Status|^Events'
  exit 1
}

echo "==> A visitor over HTTP is sent to HTTPS, with that certificate"
kubectl -n project-tls rollout status deployment tls-check --timeout=60s
cat > "$WORK/visit.sh" <<SH
curl -sk https://pebble.pebble.svc.cluster.local:15000/roots/0 > /tmp/ca
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://tls-check.$DOMAIN/
curl -s --cacert /tmp/ca -o /dev/null -w '%{http_code} verified=%{ssl_verify_result}\n' https://tls-check.$DOMAIN/
SH
kubectl run visitor --image=nginxinc/nginx-unprivileged:1.27-alpine --restart=Never --dry-run=client -o yaml -- sleep 600 | kubectl apply -f -
kubectl wait --for=condition=Ready pod/visitor --timeout=60s
for _ in $(seq 15); do
  result="$(kubectl exec -i visitor -- sh < "$WORK/visit.sh")" || true
  echo "visit: $result"
  [[ "$result" == "301 https://tls-check.$DOMAIN/"$'\n'"200 verified=0" ]] && break
  sleep 2
done
echo "$result"
[[ "$result" == "301 https://tls-check.$DOMAIN/"$'\n'"200 verified=0" ]] || { echo "ERROR: HTTPS does not work" >&2; exit 1; }
echo "OK: apps are served over HTTPS"
