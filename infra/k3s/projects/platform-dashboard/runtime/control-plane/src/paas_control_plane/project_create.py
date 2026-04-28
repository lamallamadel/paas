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

    import yaml
    
    contract = {
        "name": name,
        "displayName": f"{name.title()} Project",
        "description": "",
        "scope": "project",
        "quotas": {
            "requests.cpu": "1",
            "requests.memory": "1Gi",
            "limits.cpu": "2",
            "limits.memory": "2Gi",
            "pods": "10",
            "services": "5",
            "persistentvolumeclaims": "5",
        },
        "limits": {
            "defaultRequest": {"cpu": "100m", "memory": "128Mi"},
            "default": {"cpu": "500m", "memory": "512Mi"},
        },
        "networkPolicies": {
            "denyAll": True,
            "allowDns": True,
            "allowFromTraefik": True,
        },
        "telemetry": {"metrics": True, "logs": True},
        "apps": [],
    }
    
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(yaml.safe_dump(contract, sort_keys=False, default_flow_style=False), encoding="utf-8")
    
    registered = upsert_contract_file(root, "project", name, target)
    
    return {
        "success": True,
        "name": name,
        "contractPath": str(target),
        "profile": normalized_profile,
        "contractRegistered": registered,
        "output": f"created: {target}",
    }
