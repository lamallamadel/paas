#!/usr/bin/env python3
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

if "ingress" not in app:
    print("# no ingress defined in contract")
    sys.exit(0)

name = app["name"]
namespace = app["namespace"]
host = app["ingress"]["host"]
class_name = app.get("ingress", {}).get("className", "traefik")
middleware = app.get("ingress", {}).get("middleware")
service_port = app.get("service", {}).get("port", app["port"])
scope = app.get("scope", "project")
part_of = app.get("partOf", name)

labels = {
    "app.kubernetes.io/name": name,
    "app.kubernetes.io/part-of": part_of,
    "platform.scope": scope,
}

if scope == "project":
    labels["app.kubernetes.io/component"] = "backend"
    labels["app.kubernetes.io/managed-by"] = "platform-contract"
    labels["project.name"] = part_of
    labels["environment"] = "dev"

ingress = {
    "apiVersion": "networking.k8s.io/v1",
    "kind": "Ingress",
    "metadata": {
        "name": name,
        "namespace": namespace,
        "annotations": ({
            "traefik.ingress.kubernetes.io/router.middlewares": middleware
        } if middleware else {}),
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
                                    "port": {
                                        "number": service_port
                                    }
                                }
                            }
                        }
                    ]
                }
            }
        ]
    }
}

print(yaml.safe_dump(ingress, sort_keys=False))
