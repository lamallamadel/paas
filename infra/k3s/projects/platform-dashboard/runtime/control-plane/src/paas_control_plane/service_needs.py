"""Checks before a deployment that the apps have the services that they need."""
from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType
from typing import Any, Callable

import yaml

from .project_contract import find_project_contract


def _load() -> ModuleType:
    path = Path(__file__).resolve().parents[3] / "infra/scripts/platform/service_requirements.py"
    spec = importlib.util.spec_from_file_location("service_requirements", path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


rules = _load()


def project_of(root: Path, app: dict[str, Any]) -> dict[str, Any] | None:
    try:
        path = find_project_contract(root, rules.owner(app))
    except FileNotFoundError:
        return None
    project = yaml.safe_load(path.read_text(encoding="utf-8"))
    return project if isinstance(project, dict) else None


def cluster_keys(root: Path, namespace: str, kubectl: Callable[..., tuple[int, str, str]]) -> Any:
    return rules.live_keys(namespace, lambda args, stdin: kubectl(root, args, stdin=stdin))


def refuse(payload: dict[str, Any], apps: list[dict[str, Any]], services: dict[str, Any] | None, keys: Any) -> bool:
    """Completes the payload of a deployment. True when an app lacks something that it declares."""
    missing, texts = [], []
    try:
        for app in apps:
            for problem in rules.problems(app, services, keys):
                missing.append({"app": str(app["name"]), **problem})
                texts.append(rules.problem_text(str(app["name"]), problem))
    except RuntimeError as exc:
        payload["error"] = payload["output"] = str(exc)
        return True
    if missing:
        payload["requirements"] = missing
        payload["error"] = payload["output"] = "\n".join(dict.fromkeys(texts))
        return True
    # A guess never blocks: the app may work without the service.
    warnings = [text for app in apps for text in rules.hint_warnings(app)]
    if warnings:
        payload["warnings"] = warnings
    return False
