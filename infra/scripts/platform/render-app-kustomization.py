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

app_path = Path(sys.argv[1]).resolve()
app = yaml.safe_load(app_path.read_text())

resources = [
    "deployment.yaml",
    "service.yaml",
]

if app.get("pvcMounts"):
    resources.append("pvc.yaml")

if "ingress" in app:
    resources.append("ingress.yaml")

doc = {
    "apiVersion": "kustomize.config.k8s.io/v1beta1",
    "kind": "Kustomization",
    "resources": resources,
}

print(yaml.safe_dump(doc, sort_keys=False))
