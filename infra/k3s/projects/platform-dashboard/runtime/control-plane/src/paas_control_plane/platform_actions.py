from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from ._runtime import kubeconfig, shell_env


def platform_restart_json(root: Path, name: str, *, namespace: str | None = None, dry_run: bool = False) -> dict[str, Any]:
    if not name:
        raise ValueError("missing name")

    if dry_run:
        return {
            "status": "ok",
            "message": f"dry-run restart for {name} in namespace {namespace or 'default'}",
        }

    kube_path = kubeconfig(root)
    args = ["kubectl", "rollout", "restart", "deployment", name, "-o", "json"]
    if namespace:
        args.extend(["-n", namespace])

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

    if result.returncode != 0:
        detail = result.stderr.strip() or result.stdout.strip() or f"kubectl exited with {result.returncode}"
        raise RuntimeError(detail)

    return {
        "status": "ok",
        "message": f"restart triggered for {name}",
    }
