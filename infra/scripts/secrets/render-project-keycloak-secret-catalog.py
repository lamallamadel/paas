#!/usr/bin/env python3
"""
Render catalog.dev.yaml entries for project shared Keycloak client secrets.

Usage:
  render-project-keycloak-secret-catalog.py <project.yaml> [<project.yaml>...]

Output: YAML fragment suitable for inclusion under infra/secrets/catalog.dev.yaml: secrets:
"""
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) < 2:
    print("usage: render-project-keycloak-secret-catalog.py <project.yaml> [<project.yaml>...]", file=sys.stderr)
    sys.exit(2)

items = []

for arg in sys.argv[1:]:
    p = Path(arg).resolve()
    doc = yaml.safe_load(p.read_text()) or {}
    project_name = doc.get("name")
    kc = ((doc.get("services") or {}).get("keycloak") or {})
    if not project_name or kc.get("mode", "none") == "none":
        continue

    shared = kc.get("shared") or {}
    secret_name = shared.get("secretName", f"{project_name}-keycloak-credentials")

    values = {}
    for client in kc.get("clients") or []:
        if client.get("clientType") != "confidential":
            continue
        client_id = client["clientId"]
        key = f"{client_id.upper().replace('-', '_')}_CLIENT_SECRET"
        values[key] = f"{client_id}-dev-secret"

    if values:
        items.append({
            "namespace": "platform-shared",
            "secretName": secret_name,
            "values": values,
        })

print(yaml.safe_dump({"secrets": items}, sort_keys=False, default_flow_style=False).rstrip())
