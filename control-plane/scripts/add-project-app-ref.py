#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane/src"))

from paas_control_plane.project_contract import (
    add_app_ref_to_project_contract,
    project_app_ref_result_dict,
)


def main() -> int:
    parser = argparse.ArgumentParser(description="Add an app ref to a project contract through the control-plane boundary.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--project-name")
    group.add_argument("--project-path")
    parser.add_argument("--app-ref", required=True)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()

    try:
        result = add_app_ref_to_project_contract(
            {
                "projectName": args.project_name,
                "projectPath": args.project_path,
                "appRef": args.app_ref,
            },
            ROOT,
            write=args.write,
        )
    except Exception as exc:
        print(json.dumps({"success": False, "error": str(exc)}, indent=2, sort_keys=True), file=sys.stderr)
        return 1

    print(json.dumps(project_app_ref_result_dict(result), indent=2, sort_keys=True))
    return 0 if result.success else 1


if __name__ == "__main__":
    raise SystemExit(main())
