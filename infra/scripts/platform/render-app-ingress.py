#!/usr/bin/env python3
import os
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-ingress.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app_path = Path(sys.argv[1]).resolve()
app = yaml.safe_load(app_path.read_text())

ingress_cfg = app.get("ingress")

# ingress absent ou null
if not ingress_cfg:
    print("# no ingress defined in contract")
    sys.exit(0)

name = app["name"]
namespace = app["namespace"]

host = ingress_cfg["host"]
class_name = ingress_cfg.get("className", "traefik")
middleware = ingress_cfg.get("middleware")

service_cfg = app.get("service", {})
service_ports = service_cfg.get("ports") or []
if "port" in service_cfg:
    service_port = service_cfg["port"]
elif service_ports:
    service_port = service_ports[0]["port"]
else:
    service_port = app["port"]
scope = app.get("scope", "project")
part_of = app.get("partOf", name)

labels = {
    "app.kubernetes.io/name": name,
    "app.kubernetes.io/part-of": part_of,
    "platform.scope": scope,
}

if scope == "project":
    labels["app.kubernetes.io/component"] = "backend"
    labels["app.kubernetes.io/managed-by"] = "kustomize"
    labels["project.name"] = part_of
    labels["environment"] = "dev"

ingress = {
    "apiVersion": "networking.k8s.io/v1",
    "kind": "Ingress",
    "metadata": {
        "name": name,
        "namespace": namespace,
        "annotations": (
            {"traefik.ingress.kubernetes.io/router.middlewares": middleware}
            if middleware else {}
        ),
        "labels": labels,
    },
    "spec": {
        "ingressClassName": class_name,
        "rules": [
            {
                "host": host,
                "http": {
                    "paths": [
                        {
                            "path": "/",
                            "pathType": "Prefix",
                            "backend": {
                                "service": {
                                    "name": name,
                                    "port": {"number": service_port},
                                }
                            },
                        }
                    ]
                },
            }
        ],
    },
}

docs = [ingress]
issuer = os.environ.get("PAAS_TLS_ISSUER")
if issuer:
    ingress["metadata"]["annotations"]["cert-manager.io/cluster-issuer"] = issuer
    ingress["spec"]["tls"] = [{"hosts": [host], "secretName": f"{name}-tls"}]
    # The authority checks the address through a temporary pod of cert-manager.
    docs.append({
        "apiVersion": "networking.k8s.io/v1",
        "kind": "NetworkPolicy",
        "metadata": {"name": f"{name}-acme-solver", "namespace": namespace},
        "spec": {
            "podSelector": {"matchLabels": {"acme.cert-manager.io/http01-solver": "true"}},
            "policyTypes": ["Ingress"],
            "ingress": [{
                "from": [{
                    "namespaceSelector": {"matchLabels": {"kubernetes.io/metadata.name": "kube-system"}},
                    "podSelector": {"matchLabels": {"app.kubernetes.io/name": "traefik"}},
                }],
                "ports": [{"protocol": "TCP", "port": 8089}],
            }],
        },
    })

print(yaml.safe_dump_all(docs, sort_keys=False))
