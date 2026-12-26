#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

from contract_guardrails import POD_SECURITY_LABELS

if len(sys.argv) != 2:
    print("usage: render-app-namespace.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app = yaml.safe_load(Path(sys.argv[1]).read_text())

name = app["name"]
namespace = app["namespace"]
scope = app.get("scope", "project")
part_of = app.get("partOf", name)

labels = {
    "platform.scope": scope,
    **POD_SECURITY_LABELS,
}

if scope == "project":
    labels["project.name"] = part_of
else:
    labels["app.kubernetes.io/part-of"] = part_of

doc = {
    "apiVersion": "v1",
    "kind": "Namespace",
    "metadata": {
        "name": namespace,
        "labels": labels,
    },
}

print(yaml.safe_dump(doc, sort_keys=False))
