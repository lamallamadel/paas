#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-kustomization.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app = yaml.safe_load(Path(sys.argv[1]).read_text())
scope = app.get("scope", "project")

resources = []

if scope == "project":
    resources.append("namespace.yaml")
    if app.get("resourceQuota"):
        resources.append("resourcequota.yaml")
    if app.get("limitRange"):
        resources.append("limitrange.yaml")
    resources.extend([
        "networkpolicy-deny-all.yaml",
        "networkpolicy-allow-dns.yaml",
    ])
else:
    resources.append("namespace.yaml")

if app.get("pvcMounts"):
    for pvc in app["pvcMounts"]:
        claim_name = pvc["claimName"]
        suffix = claim_name
        prefix = f'{app["name"]}-'
        if suffix.startswith(prefix):
            suffix = suffix[len(prefix):]
        resources.append(f"pvc-{suffix}.yaml")

if app.get("configMapName"):
    resources.append("configmap.yaml")

if app.get("serviceAccountName"):
    resources.append("serviceaccount.yaml")

resources.extend([
    "deployment.yaml",
    "service.yaml",
])

if app.get("ingress"):
    resources.append("ingress.yaml")

if scope == "project" and app.get("ingress"):
    resources.append("networkpolicy-allow-from-traefik.yaml")

doc = {
    "apiVersion": "kustomize.config.k8s.io/v1beta1",
    "kind": "Kustomization",
    "resources": resources,
}

print(yaml.safe_dump(doc, sort_keys=False))
