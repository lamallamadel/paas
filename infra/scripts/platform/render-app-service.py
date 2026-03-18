#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-service.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app_path = Path(sys.argv[1]).resolve()
app = yaml.safe_load(app_path.read_text())

name = app["name"]
namespace = app["namespace"]
service_port = app.get("service", {}).get("port", app["port"])

service = {
    "apiVersion": "v1",
    "kind": "Service",
    "metadata": {
        "name": name,
        "namespace": namespace,
        "labels": {
            "app.kubernetes.io/name": name,
            "app.kubernetes.io/part-of": name,
            "app.kubernetes.io/component": "backend",
            "app.kubernetes.io/managed-by": "platform-contract",
            "platform.scope": "project",
            "project.name": name,
            "environment": "dev",
        },
    },
    "spec": {
        "selector": {
            "app.kubernetes.io/name": name
        },
        "ports": [
            {
                "name": "http",
                "port": service_port,
                "targetPort": "http",
                "protocol": "TCP",
            }
        ],
    },
}

print(yaml.safe_dump(service, sort_keys=False))
