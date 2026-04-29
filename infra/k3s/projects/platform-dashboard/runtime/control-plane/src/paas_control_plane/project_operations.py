from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

from ._runtime import command_timeout_seconds, kubeconfig, shell_env
from .project_readonly import find_project_contract




def _extract_json_object(output: str) -> dict[str, Any]:
    trimmed = output.strip()
    if not trimmed:
        raise ValueError("empty JSON output from paas runtime helper")

    lines = trimmed.splitlines()
    for index in range(len(lines) - 1, -1, -1):
        candidate = "\n".join(lines[index:]).strip()
        if not candidate.startswith("{"):
            continue
        try:
            payload = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        if isinstance(payload, dict):
            return payload

    payload = json.loads(trimmed)
    if not isinstance(payload, dict):
        raise ValueError("runtime helper JSON output must be an object")
    return payload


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
    helper = root / "infra" / "scripts" / "paas" / "paas_json.py"
    if not helper.exists():
        raise FileNotFoundError(f"paas JSON helper not found: {helper}")

    kube_path = kubeconfig(root)
    args = [
        "python3",
        str(helper),
        command,
        "--project",
        str(contract_path),
        "--root",
        str(root),
    ]
    if command == "project_rm" and purge:
        args.append("--purge")
    if kube_path:
        args.extend(["--kubeconfig", kube_path])

    result = subprocess.run(
        args,
        cwd=str(root),
        env=shell_env(kube_path),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=command_timeout_seconds(),
    )

    combined = "\n".join(part for part in [result.stdout.strip(), result.stderr.strip()] if part)

    try:
        payload = _extract_json_object(result.stdout)
    except Exception:
        payload = {
            "name": project_name,
            "namespace": "unknown",
            "success": False,
            "output": combined or f"paas runtime helper exited with code {result.returncode}",
        }

    if command == "project_rm" and "purged" not in payload:
        payload["purged"] = bool(purge)

    return payload


def deploy_project_json(root: Path, project_name: str) -> dict[str, Any]:
    return _run_operation(root, "project_deploy", project_name)


def delete_project_json(root: Path, project_name: str, *, purge: bool = False) -> dict[str, Any]:
    return _run_operation(root, "project_rm", project_name, purge=purge)
