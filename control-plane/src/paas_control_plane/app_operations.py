from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

from ._runtime import command_timeout_seconds, kubeconfig, shell_env
from .app_readonly import find_app_contract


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
    app_name: str,
    *,
    purge: bool = False,
) -> dict[str, Any]:
    if command not in {"deploy", "restart", "refresh", "rm", "build"}:
        raise ValueError(f"unsupported app operation command: {command}")

    contract_path = find_app_contract(root, app_name)
    helper = root / "infra" / "scripts" / "paas" / "paas_json.py"
    if not helper.exists():
        raise FileNotFoundError(f"paas JSON helper not found: {helper}")

    kube_path = kubeconfig(root)
    args = [
        "python3",
        str(helper),
        command,
        "--app",
        str(contract_path),
        "--root",
        str(root),
    ]
    if command == "rm" and purge:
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
            "name": app_name,
            "namespace": "unknown",
            "success": False,
            "output": combined or f"paas runtime helper exited with code {result.returncode}",
        }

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
