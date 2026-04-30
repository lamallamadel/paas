from __future__ import annotations

from pathlib import Path
from typing import Any

from .legacy_runtime import run_paas_json
from .project_readonly import find_project_contract


def _run_operation(
    root: Path,
    command: str,
    project_name: str,
    *,
    purge: bool = False,
) -> dict[str, Any]:
    if command not in {"project_deploy", "project_rm"}:
        raise ValueError(f"unsupported project operation command: {command}")

    contract_path = find_project_contract(root, project_name)

    extra_args: list[str] = []
    if command == "project_rm" and purge:
        extra_args.append("--purge")

    payload = run_paas_json(
        root,
        command,
        selector=("--project", contract_path),
        extra_args=extra_args,
        fallback={
            "name": project_name,
            "namespace": "unknown",
        },
        fallback_message_key="output",
    )

    if command == "project_rm" and "purged" not in payload:
        payload["purged"] = bool(purge)

    return payload


def deploy_project_json(root: Path, project_name: str) -> dict[str, Any]:
    return _run_operation(root, "project_deploy", project_name)


def delete_project_json(root: Path, project_name: str, *, purge: bool = False) -> dict[str, Any]:
    return _run_operation(root, "project_rm", project_name, purge=purge)
