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
from contract_guardrails import app_errors
from service_requirements import contract_errors

if len(sys.argv) != 2:
    print("usage: validate-app-contract.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

root = Path(__file__).resolve().parents[2]
schema_path = root / "platform-contract" / "app-contract.schema.json"
app_path = Path(sys.argv[1]).resolve()

schema = json.loads(schema_path.read_text())
data = yaml.safe_load(app_path.read_text())

validator = Draft202012Validator(schema)
errors = sorted(validator.iter_errors(data), key=lambda e: list(e.path))

messages = []
for err in errors:
    path = ".".join(str(x) for x in err.path) or "<root>"
    messages.append(f"- {path}: {err.message}")
messages += app_errors(data) + contract_errors(data) + app_metrics.contract_errors(data)

if messages:
    print(f"INVALID: {app_path}")
    for message in messages:
        print(message)
    sys.exit(1)

print(f"VALID: {app_path}")
