#!/usr/bin/env python3
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane/src"))

from paas_control_plane.server import run


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the PaaS control-plane HTTP server.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    args = parser.parse_args()

    run(args.host, args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
