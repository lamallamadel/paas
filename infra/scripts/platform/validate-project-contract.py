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

if messages:
    print(f"INVALID: {project_path}")
    for m in messages:
        print(m)
    sys.exit(1)

print(f"VALID: {project_path}")
