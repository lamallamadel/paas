from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from .legacy_runtime import run_paas_json_required


def _examples_dir(root: Path) -> Path:
    return root / "infra" / "platform-contract" / "examples"


def _load_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"app contract must be a YAML object: {path}")
    return data


def find_app_contract(root: Path, app_name: str) -> Path:
    examples = _examples_dir(root)

    for path in sorted(examples.glob("*.app.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        if data.get("name") == app_name:
            return path

    fallback = examples / f"{app_name}.app.yaml"
    if fallback.exists():
        return fallback

    raise FileNotFoundError(f"app contract not found for app: {app_name}")


def list_app_contracts(root: Path) -> list[tuple[str, Path]]:
    apps: list[tuple[str, Path]] = []
    for path in sorted(_examples_dir(root).glob("*.app.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        name = str(data.get("name") or path.name.removesuffix(".app.yaml"))
        apps.append((name, path))
    return apps



def _allowed_exit_codes(command: str) -> set[int]:
    if command in {"doctor", "diff"}:
        return {0, 1, 2}
    return {0, 2}


def _run_runtime_command(root: Path, command: str, contract_path: Path) -> dict[str, Any]:
    if command not in {"info", "status", "health", "events", "doctor", "diff", "metrics"}:
        raise ValueError(f"unsupported app readonly command: {command}")

    return run_paas_json_required(
        root,
        command,
        selector=("--app", contract_path),
        allowed_exit_codes=_allowed_exit_codes(command),
    )


def _fallback_app_info(name: str, contract_path: Path) -> dict[str, Any]:
    return {
        "name": name,
        "namespace": "unknown",
        "image": "unknown",
        "replicas": 0,
        "status": "unknown",
        "warnings": ["Unable to resolve app info via control-plane runtime helper"],
        "url": None,
        "profile": "default",
        "contract": str(contract_path.resolve()),
        "live": {
            "deployments": [],
            "pods": [],
            "services": [],
            "ingresses": [],
            "pvcs": [],
        },
    }


def app_info_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "info", contract_path)


def app_status_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "status", contract_path)


def list_apps_json(root: Path) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for name, contract_path in list_app_contracts(root):
        try:
            items.append(_run_runtime_command(root, "info", contract_path))
        except Exception:
            items.append(_fallback_app_info(name, contract_path))

    items.sort(key=lambda item: str(item.get("name") or ""))
    return {"items": items}


def app_health_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "health", contract_path)


def app_events_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "events", contract_path)


def app_doctor_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "doctor", contract_path)


def app_diff_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "diff", contract_path)


def app_metrics_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "metrics", contract_path)
