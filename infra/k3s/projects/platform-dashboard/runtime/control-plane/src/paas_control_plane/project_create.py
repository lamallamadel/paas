from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path
from typing import Any

from .contract_registry import upsert_contract_file


PROJECT_NAME_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")
ALLOWED_PROFILES = {"default", "web", "api"}


def _shell_env() -> dict[str, str]:
    env = dict(os.environ)
    home = env.get("HOME", "/home/ubuntu")
    env["PATH"] = f"{home}/bin:{env.get('PATH', '')}"
    return env


def _extract_json_object(output: str) -> dict[str, Any]:
    trimmed = output.strip()
    if not trimmed:
        raise ValueError("empty JSON output from project create")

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
        raise ValueError("project create JSON output must be an object")
    return payload


def create_project_json(root: Path, name: str, profile: str | None = None) -> dict[str, Any]:
    if not PROJECT_NAME_RE.fullmatch(name):
        raise ValueError("Invalid project name: lowercase letters, digits, dashes only")

    normalized_profile = profile or "default"
    if normalized_profile not in ALLOWED_PROFILES:
        raise ValueError("Invalid project profile: expected default, web, or api")

    target = root / "infra" / "platform-contract" / "examples" / f"{name}.project.yaml"
    if target.exists():
        raise FileExistsError(f"Project contract already exists: {target}")

    script = root / "infra" / "scripts" / "paas" / "paas.sh"
    if not script.exists():
        raise FileNotFoundError(f"paas script not found: {script}")

    args = ["bash", str(script), "project", "create", name]
    if normalized_profile != "default":
        args.extend(["--profile", normalized_profile])

    result = subprocess.run(
        args,
        cwd=str(root),
        env=_shell_env(),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=60,
    )

    combined = "\n".join(part for part in [result.stdout.strip(), result.stderr.strip()] if part)

    if result.returncode != 0:
        raise RuntimeError(combined or f"project create failed with code {result.returncode}")

    try:
        payload = _extract_json_object(result.stdout)
    except Exception:
        payload = {
            "success": target.exists(),
            "name": name,
            "contractPath": str(target),
            "output": combined,
        }

    payload.setdefault("success", True)
    payload.setdefault("name", name)
    payload.setdefault("contractPath", str(target))
    payload.setdefault("profile", normalized_profile)
    payload["contractRegistered"] = upsert_contract_file(root, "project", name, target)
    return payload
