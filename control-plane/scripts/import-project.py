#!/usr/bin/env python3
"""Register a project contract written by hand, read from standard input, or replace it.

kubectl -n platform-dashboard exec -i deployment/paas-control-plane -c paas-control-plane -- \
  python3 /platform/control-plane/scripts/import-project.py < aether.project.yaml

Nothing is deployed: the project then appears in the dashboard, where it can be.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane/src"))

import yaml

from paas_control_plane.contract_registry import upsert_contract_file
from paas_control_plane.project_create import PROJECT_NAME_RE


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=ROOT)
    root = parser.parse_args().root
    text = sys.stdin.read()
    doc = yaml.safe_load(text)
    name = doc.get("name") if isinstance(doc, dict) else None
    if not isinstance(name, str) or not PROJECT_NAME_RE.fullmatch(name):
        print("ERROR: this is not a project contract with a valid name", file=sys.stderr)
        return 1

    examples = root / "infra" / "platform-contract" / "examples"
    with tempfile.TemporaryDirectory(dir=examples) as tmp:
        candidate = Path(tmp, f"{name}.project.yaml")
        candidate.write_text(text, encoding="utf-8")
        checked = subprocess.run([sys.executable, str(root / "infra/scripts/platform/validate-project-contract.py"), str(candidate)],
                                 capture_output=True, text=True, check=False)
        if checked.returncode != 0:
            print((checked.stdout + checked.stderr).strip(), file=sys.stderr)
            return 1
        target = examples / candidate.name
        candidate.replace(target)
    print(json.dumps({"name": name, "contractRegistered": upsert_contract_file(root, "project", name, target)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
