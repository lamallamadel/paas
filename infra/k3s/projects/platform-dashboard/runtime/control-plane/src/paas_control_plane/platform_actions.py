from __future__ import annotations

from pathlib import Path
from typing import Any

from .k8s_runtime import kubectl_error, run_kubectl, try_kubectl_json

# Apps have their own restart operation, with its own permission.
RESTARTABLE_NAMESPACES = {"platform-shared", "platform-observability"}


def _shares_its_data_while_restarting(deployment: dict[str, Any]) -> bool:
    """A rolling restart starts the new pod before the old one stops."""
    spec = deployment.get("spec") or {}
    volumes = ((spec.get("template") or {}).get("spec") or {}).get("volumes") or []
    has_data = any("persistentVolumeClaim" in volume for volume in volumes)
    return has_data and (spec.get("strategy") or {}).get("type") != "Recreate"


def platform_restart_json(root: Path, name: str, *, namespace: str | None = None, dry_run: bool = False) -> dict[str, Any]:
    if not name:
        raise ValueError("missing name")

    if dry_run:
        return {
            "status": "ok",
            "message": f"dry-run restart for {name} in namespace {namespace or 'default'}",
        }

    if namespace not in RESTARTABLE_NAMESPACES:
        raise ValueError(f"platform restart is not allowed in namespace {namespace or '(none)'}")

    deployment, error = try_kubectl_json(root, ["get", "deployment", name, "-n", namespace, "-o", "json"])
    if error or not deployment:
        raise RuntimeError(error or f"deployment {name} not found")
    if _shares_its_data_while_restarting(deployment):
        raise RuntimeError(
            f"{name} stores data on a volume, and a rolling restart would run two pods on it. "
            "Apply its current manifest first (strategy: Recreate)."
        )

    returncode, stdout, stderr = run_kubectl(root, ["rollout", "restart", "deployment", name, "-n", namespace], timeout=60)
    if returncode != 0:
        raise RuntimeError(kubectl_error(returncode, stdout, stderr))

    returncode, stdout, stderr = run_kubectl(
        root, ["rollout", "status", "deployment", name, "-n", namespace, "--timeout=120s"], timeout=130
    )
    if returncode != 0:
        raise RuntimeError(f"{name} was restarted but is not ready: {kubectl_error(returncode, stdout, stderr)}")

    return {
        "status": "ok",
        "message": f"{name} restarted",
    }
