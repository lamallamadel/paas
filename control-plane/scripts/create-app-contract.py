#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane/src"))

from paas_control_plane.app_contract import app_contract_result_dict, create_app_contract


def main() -> int:
    parser = argparse.ArgumentParser(description="Create or render a PaaS app contract through the control-plane boundary.")
    parser.add_argument("--name", required=True)
    parser.add_argument("--namespace")
    parser.add_argument("--profile", default="default")
    parser.add_argument("--source-type", default="image", choices=["image", "git", "local"])
    parser.add_argument("--image")
    parser.add_argument("--repo")
    parser.add_argument("--ref")
    parser.add_argument("--dockerfile")
    parser.add_argument("--context")
    parser.add_argument("--registry")
    parser.add_argument("--port")
    parser.add_argument("--host")
    parser.add_argument("--replicas")
    parser.add_argument("--cpu-request")
    parser.add_argument("--cpu-limit")
    parser.add_argument("--memory-request")
    parser.add_argument("--memory-limit")
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--output-path")
    args = parser.parse_args()

    input_data = {
        "name": args.name,
        "namespace": args.namespace,
        "profile": args.profile,
        "sourceType": args.source_type,
        "image": args.image,
        "repo": args.repo,
        "ref": args.ref,
        "dockerfile": args.dockerfile,
        "context": args.context,
        "registry": args.registry,
        "port": args.port,
        "host": args.host,
        "replicas": args.replicas,
        "cpuRequest": args.cpu_request,
        "cpuLimit": args.cpu_limit,
        "memoryRequest": args.memory_request,
        "memoryLimit": args.memory_limit,
    }

    try:
        result = create_app_contract(
            input_data,
            ROOT,
            output_path=args.output_path,
            write=args.write,
        )
    except Exception as exc:
        print(json.dumps({"success": False, "error": str(exc)}, indent=2, sort_keys=True), file=sys.stderr)
        return 1

    print(json.dumps(app_contract_result_dict(result), indent=2, sort_keys=True))
    return 0 if result.success else 1


if __name__ == "__main__":
    raise SystemExit(main())
