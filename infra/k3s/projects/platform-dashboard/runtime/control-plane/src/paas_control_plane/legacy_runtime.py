from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

from ._runtime import command_timeout_seconds, kubeconfig, shell_env


def extract_json_object(output: str) -> dict[str, Any]:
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


def paas_json_helper(root: Path) -> Path:
    helper = root / "infra" / "scripts" / "paas" / "paas_json.py"
    if not helper.exists():
        raise FileNotFoundError(f"paas JSON helper not found: {helper}")
    return helper


def run_paas_json(
    root: Path,
    command: str,
    *,
    selector: tuple[str, Path],
    extra_args: list[str] | None = None,
    fallback: dict[str, Any] | None = None,
    fallback_message_key: str = "error",
) -> dict[str, Any]:
    selector_flag, selector_path = selector
    kube_path = kubeconfig(root)

    args = [
        "python3",
        str(paas_json_helper(root)),
        command,
        selector_flag,
        str(selector_path),
        "--root",
        str(root),
    ]

    if extra_args:
        args.extend(extra_args)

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

    combined = "\n".join(
        part for part in [result.stdout.strip(), result.stderr.strip()] if part
    )

    try:
        return extract_json_object(result.stdout)
    except Exception:
        payload = dict(fallback or {})
        payload.setdefault("success", False)
        payload[fallback_message_key] = (
            combined or f"paas runtime helper exited with code {result.returncode}"
        )
        return payload
