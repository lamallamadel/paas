from __future__ import annotations

from pathlib import Path
from typing import Any

from .app_readonly import find_app_contract
from .legacy_runtime import run_paas_json


def _run_operation(
    root: Path,
    command: str,
    app_name: str,
    *,
    purge: bool = False,
) -> dict[str, Any]:
    if command not in {"deploy", "restart", "refresh", "rm", "build"}:
        raise ValueError(f"unsupported app operation command: {command}")

    contract_path = find_app_contract(root, app_name)

    extra_args: list[str] = []
    if command == "rm" and purge:
        extra_args.append("--purge")

    payload = run_paas_json(
        root,
        command,
        selector=("--app", contract_path),
        extra_args=extra_args,
        fallback={
            "name": app_name,
            "namespace": "unknown",
        },
        fallback_message_key="output",
    )

    if command == "rm" and "purged" not in payload:
        payload["purged"] = bool(purge)

    return payload


def build_app_json(root: Path, app_name: str) -> dict[str, Any]:
    return _run_operation(root, "build", app_name)


def deploy_app_json(root: Path, app_name: str) -> dict[str, Any]:
    return _run_operation(root, "deploy", app_name)


def restart_app_json(root: Path, app_name: str) -> dict[str, Any]:
    return _run_operation(root, "restart", app_name)


def refresh_app_json(root: Path, app_name: str) -> dict[str, Any]:
    return _run_operation(root, "refresh", app_name)


def delete_app_json(root: Path, app_name: str, *, purge: bool = False) -> dict[str, Any]:
    return _run_operation(root, "rm", app_name, purge=purge)
