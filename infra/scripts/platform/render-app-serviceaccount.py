#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-serviceaccount.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app = yaml.safe_load(Path(sys.argv[1]).read_text())

name = app["name"]
namespace = app["namespace"]
service_account_name = app.get("serviceAccountName")
scope = app.get("scope", "project")
part_of = app.get("partOf", name)
automount = app.get("serviceAccount", {}).get("automountServiceAccountToken", False)

if not service_account_name:
    print("# no serviceaccount defined in contract")
    sys.exit(0)

labels = {
    "app.kubernetes.io/name": name,
    "app.kubernetes.io/part-of": part_of,
    "app.kubernetes.io/managed-by": "platform-contract",
    "platform.scope": scope,
}

if scope == "project":
    labels["project.name"] = part_of

doc = {
    "apiVersion": "v1",
    "kind": "ServiceAccount",
    "metadata": {
        "name": service_account_name,
        "namespace": namespace,
        "labels": labels,
    },
    "automountServiceAccountToken": automount,
}

print(yaml.safe_dump(doc, sort_keys=False))
