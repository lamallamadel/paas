from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

from ._runtime import kubeconfig, shell_env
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


def app_logs_json(root: Path, app_name: str, *, previous: bool = False) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    helper = root / "infra" / "scripts" / "paas" / "paas_json.py"
    if not helper.exists():
        raise FileNotFoundError(f"paas JSON helper not found: {helper}")

    kube_path = kubeconfig(root)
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
        timeout=60,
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

    kube_path = kubeconfig(root)
    args = ["bash", str(script), "logs", str(contract_path)]
    if kube_path:
        args.append(kube_path)
    args.append("--follow")
    if previous:
        args.append("--previous")

    return subprocess.Popen(
        args,
        cwd=str(root),
        env=shell_env(kube_path),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL,
        bufsize=1,
    )
