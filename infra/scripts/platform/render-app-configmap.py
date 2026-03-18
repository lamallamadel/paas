#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-configmap.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app = yaml.safe_load(Path(sys.argv[1]).read_text())

name = app["name"]
namespace = app["namespace"]
config_map_name = app.get("configMapName")
config_map_data = app.get("configMapData", {})
scope = app.get("scope", "project")
part_of = app.get("partOf", name)

if not config_map_name:
    print("# no configmap defined in contract")
    sys.exit(0)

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

doc = {
    "apiVersion": "v1",
    "kind": "ConfigMap",
    "metadata": {
        "name": config_map_name,
        "namespace": namespace,
        "labels": labels,
    },
    "data": config_map_data,
}

print(yaml.safe_dump(doc, sort_keys=False))
