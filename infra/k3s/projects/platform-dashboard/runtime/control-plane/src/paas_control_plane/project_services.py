from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any

from .project_contract import find_project_contract


def _kubeconfig(root: Path) -> str:
    explicit = os.environ.get("PAAS_KUBECONFIG_PATH")
    if explicit is not None:
        return explicit
    kubeconfig_env = os.environ.get("KUBECONFIG")
    if kubeconfig_env:
        return kubeconfig_env
    if os.environ.get("PAAS_K8S_AUTH_MODE") == "incluster":
        return ""
    return str(root / ".kube" / "paas-dev-k3s.yaml")


def _timeout_seconds() -> float:
    raw = os.environ.get("PAAS_CONTROL_PLANE_COMMAND_TIMEOUT_MS", "180000")
    try:
        timeout_ms = int(raw)
    except ValueError:
        timeout_ms = 180000
    return max(timeout_ms, 1000) / 1000


def _shell_env(kubeconfig: str) -> dict[str, str]:
    env = dict(os.environ)
    home = env.get("HOME", "/home/ubuntu")
    env["PATH"] = f"{home}/bin:{env.get('PATH', '')}"
    if kubeconfig:
        env["KUBECONFIG"] = kubeconfig
    return env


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


def _run_service_command(
    root: Path,
    project_name: str,
    command: str,
    extra: list[str],
) -> dict[str, Any]:
    if command not in {
        "service_info",
        "service_add",
        "service_remove",
        "service_attach",
        "service_detach",
    }:
        raise ValueError(f"unsupported project service command: {command}")

    project_path = find_project_contract(root, project_name)
    helper = root / "infra" / "scripts" / "paas" / "paas_json.py"
    if not helper.exists():
        raise FileNotFoundError(f"paas JSON helper not found: {helper}")

    kubeconfig = _kubeconfig(root)
    args = [
        "python3",
        str(helper),
        command,
        "--app",
        str(project_path),
        "--root",
        str(root),
        *extra,
    ]
    if kubeconfig:
        args.extend(["--kubeconfig", kubeconfig])

    result = subprocess.run(
        args,
        cwd=str(root),
        env=_shell_env(kubeconfig),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=_timeout_seconds(),
    )

    combined = "\n".join(part for part in [result.stdout.strip(), result.stderr.strip()] if part)

    try:
        payload = _extract_json_object(result.stdout)
    except Exception:
        payload = {
            "success": False,
            "project": project_name,
            "error": combined or f"paas runtime helper exited with code {result.returncode}",
        }

    return payload


def service_info_json(root: Path, project_name: str, service_type: str) -> dict[str, Any]:
    return _run_service_command(root, project_name, "service_info", [service_type])


def add_service_json(
    root: Path,
    project_name: str,
    service_type: str,
    mode: str,
    options: list[str] | None = None,
) -> dict[str, Any]:
    return _run_service_command(
        root,
        project_name,
        "service_add",
        [service_type, mode, *(options or [])],
    )


def remove_service_json(root: Path, project_name: str, service_type: str) -> dict[str, Any]:
    return _run_service_command(root, project_name, "service_remove", [service_type])


def attach_service_json(
    root: Path,
    project_name: str,
    service_type: str,
    app_name: str,
    alias: str | None = None,
    theme: dict[str, Any] | None = None,
) -> dict[str, Any]:
    extra = [service_type, app_name]
    if alias:
        extra.append(f"--as={alias}")
    login_theme = (theme or {}).get("login")
    if login_theme:
        extra.append(f"--theme-login={login_theme}")
    return _run_service_command(root, project_name, "service_attach", extra)


def detach_service_json(
    root: Path,
    project_name: str,
    service_type: str,
    app_name: str,
) -> dict[str, Any]:
    return _run_service_command(root, project_name, "service_detach", [service_type, app_name])
