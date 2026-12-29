#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-limitrange.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app = yaml.safe_load(Path(sys.argv[1]).read_text())

name = app["name"]
namespace = app["namespace"]
scope = app.get("scope", "project")

# It applies to every app of the namespace: by default, the project sets it.
if scope != "project" or not app.get("limitRange"):
    print("# no limitrange")
    sys.exit(0)

limits = app["limitRange"]

doc = {
    "apiVersion": "v1",
    "kind": "LimitRange",
    "metadata": {
        "name": f"{name}-limits",
        "namespace": namespace,
    },
    "spec": {
        "limits": [
            {
                "type": "Container",
                **limits,
            }
        ]
    },
}

print(yaml.safe_dump(doc, sort_keys=False))
