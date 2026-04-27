#!/usr/bin/env python3
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "control-plane/src"
sys.path.insert(0, str(SRC))

from paas_control_plane.contract_validation import validate_contract_file, validation_result_json


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate a PaaS app/project contract through the control-plane boundary.")
    parser.add_argument("--kind", choices=["app", "project"], required=True)
    parser.add_argument("path")
    args = parser.parse_args()

    result = validate_contract_file(args.path, args.kind, ROOT)
    print(validation_result_json(result))
    return 0 if result.valid else 1


if __name__ == "__main__":
    raise SystemExit(main())
