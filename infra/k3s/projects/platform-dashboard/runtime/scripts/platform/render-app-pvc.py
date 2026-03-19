#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-pvc.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app_path = Path(sys.argv[1]).resolve()
app = yaml.safe_load(app_path.read_text())

name = app["name"]
namespace = app["namespace"]
scope = app.get("scope", "project")
part_of = app.get("partOf", name)
pvc_mounts = app.get("pvcMounts", [])

labels = {
    "app.kubernetes.io/name": name,
    "app.kubernetes.io/part-of": part_of,
    "platform.scope": scope,
}

if scope == "project":
    labels["project.name"] = part_of
    labels["environment"] = "dev"

for pvc in pvc_mounts:
    if "size" not in pvc or "accessModes" not in pvc:
        print(f"missing PVC rendering fields on claimName={pvc.get('claimName')}", file=sys.stderr)
        sys.exit(1)

docs = []
for pvc in pvc_mounts:
    docs.append({
        "apiVersion": "v1",
        "kind": "PersistentVolumeClaim",
        "metadata": {
            "name": pvc["claimName"],
            "namespace": namespace,
            "labels": dict(labels),
        },
        "spec": {
            "accessModes": pvc["accessModes"],
            "resources": {
                "requests": {
                    "storage": pvc["size"]
                }
            },
        },
    })

print(yaml.safe_dump_all(docs, sort_keys=False))
