#!/usr/bin/env python3
import json
import sys
from pathlib import Path

try:
    import yaml
    from jsonschema import Draft202012Validator
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

import app_metrics
from contract_guardrails import project_errors
from service_requirements import contract_errors

if len(sys.argv) != 2:
    print("usage: validate-project-contract.py <project.yaml>", file=sys.stderr)
    sys.exit(2)

infra_root = Path(__file__).resolve().parents[2]
repo_root = infra_root.parent
schema_path = infra_root / "platform-contract" / "project-contract.schema.json"
project_path = Path(sys.argv[1]).resolve()

schema = json.loads(schema_path.read_text())
data = yaml.safe_load(project_path.read_text())

validator = Draft202012Validator(schema)
errors = sorted(validator.iter_errors(data), key=lambda e: list(e.path))
messages = []

for err in errors:
    path = ".".join(str(x) for x in err.path) or "<root>"
    messages.append(f"- {path}: {err.message}")

messages += project_errors(data, repo_root)

kc = ((data or {}).get("services") or {}).get("keycloak") or {}
theme = kc.get("theme") or {}

for field in ("login", "account", "email"):
    theme_name = theme.get(field)
    if theme_name:
        theme_dir = infra_root / "platform-auth" / "themes" / theme_name
        if not theme_dir.is_dir():
            messages.append(f"- services.keycloak.theme.{field}: theme directory not found: {theme_dir}")
        else:
            props = theme_dir / "theme.properties"
            if not props.is_file():
                messages.append(f"- services.keycloak.theme.{field}: missing theme.properties in {theme_dir}")

assets = theme.get("assets") or {}
for key in ("logo", "favicon"):
    rel = assets.get(key)
    if rel:
        asset_path = repo_root / rel
        if not asset_path.exists():
            messages.append(f"- services.keycloak.theme.assets.{key}: path not found relative to repo root: {asset_path}")

source = theme.get("source") or {}
source_path = source.get("path")
if source_path:
    resolved = repo_root / source_path
    if not resolved.exists():
        messages.append(f"- services.keycloak.theme.source.path: path not found relative to repo root: {resolved}")

# Validate app-specific keycloak themes
apps = data.get("apps") or []
for i, app in enumerate(apps):
    if not isinstance(app, dict):
        continue
    messages += contract_errors(app, f"apps.{i}.") + app_metrics.contract_errors(app, f"apps.{i}.")
    attached = app.get("attachedServices") or []
    for j, att in enumerate(attached):
        if not isinstance(att, dict) or att.get("service") != "keycloak":
            continue
        params = att.get("params") or {}
        app_theme = params.get("theme") or {}
        # Only login theme is supported per-app (client-level) at this time
        for field in ("login",):
            theme_name = app_theme.get(field)
            if theme_name:
                theme_dir = infra_root / "platform-auth" / "themes" / theme_name
                path_prefix = f"apps[{i}].attachedServices[{j}].params.theme.{field}"
                if not theme_dir.is_dir():
                    messages.append(f"- {path_prefix}: theme directory not found: {theme_dir}")
                else:
                    props = theme_dir / "theme.properties"
                    if not props.is_file():
                        messages.append(f"- {path_prefix}: missing theme.properties in {theme_dir}")

if messages:
    print(f"INVALID: {project_path}")
    for m in messages:
        print(m)
    sys.exit(1)

print(f"VALID: {project_path}")
