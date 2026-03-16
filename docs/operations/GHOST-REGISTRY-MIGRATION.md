# Ghost Registry Migration — Ops Notes

## Namespace
project-ghost-registry

## Host dev
ghost-registry.dev.local

## Service
ghost-registry:3000

## Volumes persistants
- ghost-registry-data -> /data
- ghost-registry-packages -> /app/packages

## Pré-requis
- image registry buildée/pushée
- ligne image du deployment remplacée
- kubeconfig cluster dev chargé

## Verdict de validation dev
- ingress / service / endpoints / deployment / pod : OK
- `GET /health` : HTTP 200
- `GET /` : HTTP 404 par design applicatif
- routes API vivantes confirmées :
  - `GET /api/extensions`
  - `GET /api/categories`
- base SQLite initialement vide au runtime
- aucun mécanisme de seed automatique trouvé dans le déploiement K8s ou le runtime
- seed manuel validé via `node /app/db/seed.js`
- données seedées persistées après `rollout restart` grâce au PVC

## Commandes
kubectl apply -k infra/k3s/projects/project-ghost-registry
kubectl rollout status deployment/ghost-registry -n project-ghost-registry --timeout=180s
kubectl get pods -n project-ghost-registry -o wide
kubectl get ingress -n project-ghost-registry
kubectl logs deploy/ghost-registry -n project-ghost-registry

## Vérifications HTTP utiles
kubectl -n project-ghost-registry port-forward svc/ghost-registry 18080:3000
python3 - <<'CHECK'
import urllib.request
for path in ["/health", "/api/extensions", "/api/categories"]:
    with urllib.request.urlopen("http://127.0.0.1:18080" + path) as r:
        print(path, r.status, r.read(4000).decode("utf-8", "replace"))
CHECK
