from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from .contract_registry import upsert_contract_file


PROJECT_NAME_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")
ALLOWED_PROFILES = {"default", "web", "api"}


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
            "requests.cpu": "2",
            "requests.memory": "4Gi",
            "limits.cpu": "4",
            "limits.memory": "8Gi",
            "pods": "20",
            "services": "10",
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
