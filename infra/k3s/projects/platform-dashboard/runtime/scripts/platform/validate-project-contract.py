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

root = Path(__file__).resolve().parents[2]
schema_path = root / "platform-contract" / "project-contract.schema.json"
project_path = Path(sys.argv[1]).resolve()

schema = json.loads(schema_path.read_text())
data = yaml.safe_load(project_path.read_text())

validator = Draft202012Validator(schema)
errors = sorted(validator.iter_errors(data), key=lambda e: list(e.path))

if errors:
    print(f"INVALID: {project_path}")
    for err in errors:
        path = ".".join(str(x) for x in err.path) or "<root>"
        print(f"- {path}: {err.message}")
    sys.exit(1)

print(f"VALID: {project_path}")
