#!/usr/bin/env python3
"""Update the image field in an app contract YAML file and persist registry state.

Usage:
  python3 update_contract_image.py <contract.app.yaml> <new-image>
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import yaml


def detect_root(contract_path: Path) -> Path:
    for candidate in [contract_path.parent, *contract_path.parents]:
        if (candidate / "infra" / "platform-contract").exists():
            return candidate
    return Path("/platform")


def persist_registry(root: Path, contract_path: Path, doc: dict, yaml_text: str) -> None:
    control_src = root / "control-plane" / "src"
    if not control_src.exists():
        return

    sys.path.insert(0, str(control_src))

    try:
        from paas_control_plane.contract_registry import registry_enabled
        from paas_control_plane.embedded_apps import is_embedded, save_app_contract
    except Exception as exc:
        print(f"WARNING: contract registry import unavailable: {exc}", file=sys.stderr)
        return

    if not registry_enabled() and not is_embedded(root, contract_path):
        return

    name = str(doc.get("name") or contract_path.name.removesuffix(".app.yaml"))
    save_app_contract(root, name, contract_path, yaml_text)


def main() -> None:
    if len(sys.argv) != 3:
        print(f"usage: {sys.argv[0]} <contract.app.yaml> <new-image>", file=sys.stderr)
        sys.exit(1)

    contract_path = Path(sys.argv[1]).resolve()
    new_image = sys.argv[2]

    doc = yaml.safe_load(contract_path.read_text(encoding="utf-8"))
    if not isinstance(doc, dict):
        raise SystemExit(f"app contract must be a YAML object: {contract_path}")

    doc["image"] = new_image

    # Images built by the platform are pushed to GHCR and require credentials
    # when the package is private. registry_pull_secret.py gives the project one that
    # can only read, unless the contract already declares its own.
    if new_image.startswith("ghcr.io/") and not doc.get("imagePullSecretName"):
        doc["imagePullSecretName"] = "registry-pull"

    yaml_text = yaml.safe_dump(doc, default_flow_style=False, sort_keys=False)
    # In one step: the control plane reads this file at any time.
    temporary = contract_path.with_name(f".{contract_path.name}.{os.getpid()}.tmp")
    temporary.write_text(yaml_text, encoding="utf-8")
    temporary.replace(contract_path)

    root = detect_root(contract_path)
    persist_registry(root, contract_path, doc, yaml_text)

    print(f"updated contract image: {contract_path} -> {new_image}")


if __name__ == "__main__":
    main()
