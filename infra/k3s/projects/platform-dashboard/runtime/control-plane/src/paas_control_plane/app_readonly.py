from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from .legacy_runtime import run_paas_json_required


def _examples_dir(root: Path) -> Path:
    return root / "infra" / "platform-contract" / "examples"


def _load_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"app contract must be a YAML object: {path}")
    return data


def find_app_contract(root: Path, app_name: str) -> Path:
    examples = _examples_dir(root)

    for path in sorted(examples.glob("*.app.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        if data.get("name") == app_name:
            return path

    fallback = examples / f"{app_name}.app.yaml"
    if fallback.exists():
        return fallback

    raise FileNotFoundError(f"app contract not found for app: {app_name}")


def list_app_contracts(root: Path) -> list[tuple[str, Path]]:
    apps: list[tuple[str, Path]] = []
    for path in sorted(_examples_dir(root).glob("*.app.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        name = str(data.get("name") or path.name.removesuffix(".app.yaml"))
        apps.append((name, path))
    return apps



def _allowed_exit_codes(command: str) -> set[int]:
    if command in {"doctor", "diff"}:
        return {0, 1, 2}
    return {0, 2}


def _run_runtime_command(root: Path, command: str, contract_path: Path) -> dict[str, Any]:
    if command not in {"info", "status", "health", "events", "doctor", "diff", "metrics"}:
        raise ValueError(f"unsupported app readonly command: {command}")

    return run_paas_json_required(
        root,
        command,
        selector=("--app", contract_path),
        allowed_exit_codes=_allowed_exit_codes(command),
    )


def _app_status_fallback(doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": doc.get("name"),
        "namespace": doc.get("namespace", "unknown"),
        "status": "unknown",
        "warnings": ["Live app status is not available"],
        "deployments": [],
        "pods": [],
        "services": [],
        "ingresses": [],
        "pvcs": [],
    }


def _direct_app_info(root: Path, contract_path: Path) -> dict[str, Any]:
    doc = _load_yaml(contract_path)
    name = str(doc.get("name") or contract_path.name.removesuffix(".app.yaml"))

    try:
        status_payload = _run_runtime_command(root, "status", contract_path)
    except Exception as exc:
        status_payload = _app_status_fallback(doc)
        status_payload["warnings"] = [f"Unable to resolve live app status via control-plane runtime helper: {exc}"]

    host = (doc.get("ingress") or {}).get("host") if isinstance(doc.get("ingress"), dict) else None
    warnings = status_payload.get("warnings", [])
    if not isinstance(warnings, list):
        warnings = [str(warnings)]

    return {
        "name": name,
        "namespace": doc.get("namespace", "unknown"),
        "image": doc.get("image", "unknown"),
        "replicas": doc.get("replicas", 1),
        "port": doc.get("port"),
        "host": host,
        "url": f"http://{host}" if host else None,
        "profile": doc.get("profile", "default"),
        "contract": str(contract_path.resolve()),
        "healthPath": doc.get("healthPath", "/"),
        "scope": doc.get("scope"),
        "ingress": doc.get("ingress"),
        "service": doc.get("service"),
        "resources": doc.get("resources"),
        "configMapData": doc.get("configMapData"),
        "pvcMounts": doc.get("pvcMounts"),
        "secretName": doc.get("secretName"),
        "env": doc.get("env"),
        "deploymentStrategy": doc.get("deploymentStrategy"),
        "warnings": warnings,
        "status": status_payload.get("status", "unknown"),
        "live": {
            "deployments": status_payload.get("deployments", []),
            "pods": status_payload.get("pods", []),
            "services": status_payload.get("services", []),
            "ingresses": status_payload.get("ingresses", []),
            "pvcs": status_payload.get("pvcs", []),
        },
    }


def _fallback_app_info(name: str, contract_path: Path) -> dict[str, Any]:
    return {
        "name": name,
        "namespace": "unknown",
        "image": "unknown",
        "replicas": 0,
        "status": "unknown",
        "warnings": ["Unable to resolve app info via control-plane runtime helper"],
        "url": None,
        "profile": "default",
        "contract": str(contract_path.resolve()),
        "live": {
            "deployments": [],
            "pods": [],
            "services": [],
            "ingresses": [],
            "pvcs": [],
        },
    }


def app_info_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _direct_app_info(root, contract_path)


def app_status_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "status", contract_path)


def list_apps_json(root: Path) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for name, contract_path in list_app_contracts(root):
        try:
            items.append(_direct_app_info(root, contract_path))
        except Exception:
            items.append(_fallback_app_info(name, contract_path))

    items.sort(key=lambda item: str(item.get("name") or ""))
    return {"items": items}


def app_health_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "health", contract_path)


def app_events_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "events", contract_path)


def app_doctor_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "doctor", contract_path)


def app_diff_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "diff", contract_path)


def app_metrics_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "metrics", contract_path)
