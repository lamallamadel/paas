from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any

from .app_readonly import find_app_contract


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
    raw = os.environ.get("PAAS_CONTROL_PLANE_COMMAND_TIMEOUT_MS", "45000")
    try:
        timeout_ms = int(raw)
    except ValueError:
        timeout_ms = 45000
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


def app_logs_json(root: Path, app_name: str, *, previous: bool = False) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    helper = root / "infra" / "scripts" / "paas" / "paas_json.py"
    if not helper.exists():
        raise FileNotFoundError(f"paas JSON helper not found: {helper}")

    kubeconfig = _kubeconfig(root)
    args = [
        "python3",
        str(helper),
        "logs",
        "--app",
        str(contract_path),
        "--root",
        str(root),
    ]
    if previous:
        args.append("--previous")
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
            "name": app_name,
            "namespace": "unknown",
            "pod": None,
            "container": None,
            "lines": [combined or f"paas runtime helper exited with code {result.returncode}"],
        }

    lines = payload.get("lines")
    if not isinstance(lines, list):
        lines = []
        payload["lines"] = lines

    payload["previous"] = previous
    payload["output"] = "\n".join(str(line) for line in lines)
    return payload



def app_logs_follow_process(
    root: Path,
    app_name: str,
    *,
    previous: bool = False,
) -> subprocess.Popen[str]:
    contract_path = find_app_contract(root, app_name)
    script = root / "infra" / "scripts" / "paas" / "paas.sh"
    if not script.exists():
        raise FileNotFoundError(f"paas script not found: {script}")

    kubeconfig = _kubeconfig(root)
    args = ["bash", str(script), "logs", str(contract_path)]
    if kubeconfig:
        args.append(kubeconfig)
    args.append("--follow")
    if previous:
        args.append("--previous")

    return subprocess.Popen(
        args,
        cwd=str(root),
        env=_shell_env(kubeconfig),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL,
        bufsize=1,
    )
