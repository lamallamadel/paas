#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-resourcequota.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app = yaml.safe_load(Path(sys.argv[1]).read_text())

name = app["name"]
namespace = app["namespace"]
scope = app.get("scope", "project")

if scope != "project":
    print("# no resourcequota for non-project scope")
    sys.exit(0)

quota = app.get("resourceQuota", {
    "requests.cpu": "1",
    "requests.memory": "1Gi",
    "limits.cpu": "2",
    "limits.memory": "2Gi",
    "pods": "10",
    "services": "5",
    "persistentvolumeclaims": "5",
})

doc = {
    "apiVersion": "v1",
    "kind": "ResourceQuota",
    "metadata": {
        "name": f"{name}-quota",
        "namespace": namespace,
    },
    "spec": {
        "hard": quota
    },
}

print(yaml.safe_dump(doc, sort_keys=False))
