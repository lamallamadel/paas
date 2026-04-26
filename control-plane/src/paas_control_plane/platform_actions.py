from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any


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


def _shell_env(kubeconfig: str) -> dict[str, str]:
    env = dict(os.environ)
    home = env.get("HOME", "/home/ubuntu")
    env["PATH"] = f"{home}/bin:{env.get('PATH', '')}"
    if kubeconfig:
        env["KUBECONFIG"] = kubeconfig
    return env


def platform_restart_json(root: Path, name: str, *, dry_run: bool = False) -> dict[str, Any]:
    if not name:
        raise ValueError("missing name")

    if dry_run:
        return {
            "status": "ok",
            "message": f"dry-run restart for {name}",
        }

    kubeconfig = _kubeconfig(root)
    result = subprocess.run(
        ["kubectl", "rollout", "restart", "deployment", name, "-o", "json"],
        cwd=str(root),
        env=_shell_env(kubeconfig),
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
