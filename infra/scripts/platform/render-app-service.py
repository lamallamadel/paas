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
service_cfg = app.get("service", {})
service_port = service_cfg.get("port", app["port"])
service_ports = service_cfg.get("ports")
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

service = {
    "apiVersion": "v1",
    "kind": "Service",
    "metadata": {
        "name": name,
        "namespace": namespace,
        "labels": labels,
    },
    "spec": {
        "selector": {
            "app.kubernetes.io/name": name
        },
        "ports": [],
    },
}

if service_ports:
    service["spec"]["ports"] = []
    for port_cfg in service_ports:
        service["spec"]["ports"].append({
            "name": port_cfg["name"],
            "port": port_cfg["port"],
            "targetPort": port_cfg["targetPort"],
            "protocol": port_cfg.get("protocol", "TCP"),
        })
else:
    service["spec"]["ports"] = [
        {
            "name": "http",
            "port": service_port,
            "targetPort": "http",
            "protocol": "TCP",
        }
    ]

print(yaml.safe_dump(service, sort_keys=False))
