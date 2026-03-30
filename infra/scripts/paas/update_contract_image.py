#!/usr/bin/env python3
"""Update the image field in an app contract YAML file.

Usage: python3 update_contract_image.py <contract.app.yaml> <new-image>
"""

import sys
from pathlib import Path

import yaml


def main() -> None:
    if len(sys.argv) != 3:
        print(f"usage: {sys.argv[0]} <contract.app.yaml> <new-image>", file=sys.stderr)
        sys.exit(1)

    contract_path = Path(sys.argv[1])
    new_image = sys.argv[2]

    doc = yaml.safe_load(contract_path.read_text())
    doc["image"] = new_image
    contract_path.write_text(yaml.dump(doc, default_flow_style=False, sort_keys=False))


if __name__ == "__main__":
    main()
