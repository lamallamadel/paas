from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from .k8s_runtime import run_kubectl_json
from .app_readonly import find_app_contract

# See infra/scripts/platform/render-build-job.py.
BUILD_NAMESPACE = "platform-builds"


def _is_placeholder_image(value: Any) -> bool:
    return isinstance(value, str) and "<will-be-set-by-build>" in value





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

    try:
        data = run_kubectl_json(
            root,
            [
                "-n",
                BUILD_NAMESPACE,
                "get",
                "jobs",
                "-l",
                f"app.kubernetes.io/name={app_name},purpose=build,paas.build/namespace={doc.get('namespace')}",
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
        if image_configured:
            return {
                "buildRequired": True,
                "status": "succeeded",
                "sourceType": "git",
                "imageConfigured": True,
                "imagePlaceholder": False,
                "deployable": True,
                "repoConfigured": repo_configured,
                "reason": "Build completed and the contract image is resolved",
                "warnings": [],
            }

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
