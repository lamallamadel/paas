from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any

import yaml

from .app_readonly import find_app_contract


def _is_placeholder_image(value: Any) -> bool:
    return isinstance(value, str) and "<will-be-set-by-build>" in value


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


def _kubectl_json(root: Path, args: list[str]) -> dict[str, Any]:
    kubeconfig = _kubeconfig(root)
    result = subprocess.run(
        ["kubectl", *args],
        cwd=str(root),
        env=_shell_env(kubeconfig),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=30,
    )
    if result.returncode != 0:
        detail = result.stderr.strip() or result.stdout.strip() or f"kubectl exited with {result.returncode}"
        raise RuntimeError(detail)

    payload = json.loads(result.stdout)
    if not isinstance(payload, dict):
        raise ValueError("kubectl JSON output must be an object")
    return payload


def app_build_status_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    doc = yaml.safe_load(contract_path.read_text(encoding="utf-8"))
    if not isinstance(doc, dict):
        raise ValueError(f"app contract must be a YAML object: {contract_path}")

    source = doc.get("source") if isinstance(doc.get("source"), dict) else {}
    image = doc.get("image")
    image_placeholder = _is_placeholder_image(image)
    image_configured = isinstance(image, str) and bool(image.strip()) and not image_placeholder

    source_type = source.get("type") if isinstance(source, dict) else None

    if not source_type or source_type == "image":
        return {
            "buildRequired": False,
            "status": "not_applicable",
            "sourceType": "image",
            "imageConfigured": image_configured,
            "imagePlaceholder": image_placeholder,
            "deployable": image_configured,
            "repoConfigured": False,
            "reason": (
                "Image source configured"
                if image_configured
                else "Placeholder image unresolved"
                if image_placeholder
                else "Image not configured"
            ),
            "warnings": [] if image_configured else ["No deployable image is configured for this app yet."],
        }

    if source_type == "local":
        return {
            "buildRequired": False,
            "status": "not_supported",
            "sourceType": "local",
            "imageConfigured": image_configured,
            "imagePlaceholder": image_placeholder,
            "deployable": image_configured,
            "repoConfigured": False,
            "reason": "Local source requires an external delivery step",
            "warnings": ["Local source is declared but no dashboard build workflow is available."],
        }

    repo = source.get("repo") if isinstance(source, dict) else None
    repo_configured = isinstance(repo, str) and bool(repo.strip())
    namespace = str(doc.get("namespace") or "")

    try:
        data = _kubectl_json(
            root,
            [
                "-n",
                namespace,
                "get",
                "jobs",
                "-l",
                f"app.kubernetes.io/name={app_name},purpose=build",
                "-o",
                "json",
            ],
        )
    except Exception as exc:
        message = str(exc)
        return {
            "buildRequired": True,
            "status": "unknown",
            "sourceType": "git",
            "imageConfigured": image_configured,
            "imagePlaceholder": image_placeholder,
            "deployable": False,
            "repoConfigured": repo_configured,
            "reason": message,
            "warnings": [message],
        }

    raw_items = data.get("items") or []
    items = [item for item in raw_items if isinstance(item, dict)]
    items.sort(key=lambda item: str((item.get("metadata") or {}).get("creationTimestamp") or ""))

    if not items:
        return {
            "buildRequired": True,
            "status": "not_started",
            "sourceType": "git",
            "imageConfigured": image_configured,
            "imagePlaceholder": image_placeholder,
            "deployable": False,
            "repoConfigured": repo_configured,
            "reason": "No build has been triggered yet" if repo_configured else "Repository not configured",
            "warnings": (
                ["Git source is configured, but no build job has been executed yet."]
                if repo_configured
                else ["Git source is selected, but repository information is incomplete."]
            ),
        }

    latest = items[-1]
    metadata = latest.get("metadata") if isinstance(latest.get("metadata"), dict) else {}
    status_obj = latest.get("status") if isinstance(latest.get("status"), dict) else {}
    conditions = status_obj.get("conditions") if isinstance(status_obj.get("conditions"), list) else []

    complete = next((item for item in conditions if isinstance(item, dict) and item.get("type") == "Complete"), None)
    failed = next((item for item in conditions if isinstance(item, dict) and item.get("type") == "Failed"), None)

    status = "pending"
    if isinstance(complete, dict) and complete.get("status") == "True":
        status = "succeeded"
    elif isinstance(failed, dict) and failed.get("status") == "True":
        status = "failed"
    elif int(status_obj.get("active") or 0) > 0:
        status = "running"

    return {
        "buildRequired": True,
        "status": status,
        "jobName": metadata.get("name"),
        "sourceType": "git",
        "imageConfigured": image_configured,
        "imagePlaceholder": image_placeholder,
        "deployable": status == "succeeded",
        "repoConfigured": repo_configured,
        "reason": (
            "Latest build completed"
            if status == "succeeded"
            else "Build job is running"
            if status == "running"
            else "Latest build failed"
            if status == "failed"
            else "Build job exists but is not complete"
        ),
        "warnings": [],
    }
