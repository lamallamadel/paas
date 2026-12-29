"""Shared runtime utilities for subprocess-based adapters.

All modules that invoke kubectl or infra scripts should import from here
instead of maintaining their own copies of these helpers.
"""
from __future__ import annotations

import os
from pathlib import Path


def kubeconfig(root: Path) -> str:
    """Resolve the kubeconfig path for subprocess calls.

    Resolution order:
    1. PAAS_KUBECONFIG_PATH — explicit override for testing / CI
    2. KUBECONFIG — standard env var (may contain colon-separated list; we
       take the first entry as the effective single-file path)
    3. PAAS_K8S_AUTH_MODE=incluster — return empty string (kubectl uses
       the pod service-account token automatically)
    4. The null device: no cluster was chosen, so kubectl must not find one
       in the personal configuration of the user
    """
    explicit = os.environ.get("PAAS_KUBECONFIG_PATH")
    if explicit is not None:
        return explicit
    kubeconfig_env = os.environ.get("KUBECONFIG")
    if kubeconfig_env:
        return kubeconfig_env
    if os.environ.get("PAAS_K8S_AUTH_MODE") == "incluster":
        return ""
    return os.devnull


def shell_env(kube_path: str) -> dict[str, str]:
    """Build a subprocess environment with PATH and KUBECONFIG set."""
    env = dict(os.environ)
    home = env.get("HOME", "/home/ubuntu")
    env["PATH"] = f"{home}/bin:{env.get('PATH', '')}"
    if kube_path:
        env["KUBECONFIG"] = kube_path
    return env


def command_timeout_seconds() -> float:
    """Return the configured subprocess timeout in seconds (default 180 s)."""
    raw = os.environ.get("PAAS_CONTROL_PLANE_COMMAND_TIMEOUT_MS", "180000")
    try:
        timeout_ms = int(raw)
    except ValueError:
        timeout_ms = 180000
    return max(timeout_ms, 1000) / 1000


def safe_path_under_root(root: Path, candidate: Path) -> Path:
    """Resolve *candidate* and assert it stays under *root*.

    Raises ValueError if the resolved path escapes the root tree.
    Used to prevent path-traversal vulnerabilities in write paths.
    """
    root_resolved = root.resolve()
    candidate_resolved = candidate.resolve()
    if candidate_resolved != root_resolved and root_resolved not in candidate_resolved.parents:
        raise ValueError(
            f"path escapes repository root: {candidate} resolved to "
            f"{candidate_resolved}, which is not under {root_resolved}"
        )
    return candidate_resolved
