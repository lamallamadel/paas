from __future__ import annotations

from pathlib import Path
from typing import Any

from .k8s_runtime import kubectl_error, run_kubectl


def platform_restart_json(root: Path, name: str, *, namespace: str | None = None, dry_run: bool = False) -> dict[str, Any]:
    if not name:
        raise ValueError("missing name")

    if dry_run:
        return {
            "status": "ok",
            "message": f"dry-run restart for {name} in namespace {namespace or 'default'}",
        }

    args = ["rollout", "restart", "deployment", name, "-o", "json"]
    if namespace:
        args.extend(["-n", namespace])

    returncode, stdout, stderr = run_kubectl(root, args, timeout=60)
    if returncode != 0:
        raise RuntimeError(kubectl_error(returncode, stdout, stderr))

    return {
        "status": "ok",
        "message": f"restart triggered for {name}",
    }
