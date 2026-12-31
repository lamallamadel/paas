#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT_DIR / "control-plane" / "src"))

from paas_control_plane import file_buckets  # noqa: E402
from paas_control_plane.contract_registry import seed_example_contracts  # noqa: E402
from paas_control_plane.operation_store import reconcile_operations_json  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Run accepted PaaS control-plane operations.")
    parser.add_argument("--limit", type=int, default=10)
    parser.add_argument("--interval", type=float, default=2.0)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()

    seed_result = seed_example_contracts(ROOT_DIR)
    print(json.dumps({"contract_registry_bootstrap": seed_result}, sort_keys=True), flush=True)

    while True:
        try:
            file_buckets.sync(ROOT_DIR)
        except Exception as exc:
            print(f"WARNING: pool of buckets not read: {type(exc).__name__}", flush=True)
        result = reconcile_operations_json(ROOT_DIR, limit=args.limit)
        print(json.dumps(result, indent=2, sort_keys=True), flush=True)

        if args.once:
            return 0

        time.sleep(args.interval)


if __name__ == "__main__":
    raise SystemExit(main())
