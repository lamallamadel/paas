from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from .legacy_runtime import run_paas_json_required
from .contract_registry import restore_contracts
from .project_contract import find_project_contract


def _examples_dir(root: Path) -> Path:
    return root / "infra" / "platform-contract" / "examples"


def _load_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"project contract must be a YAML object: {path}")
    return data


def list_project_contracts(root: Path) -> list[tuple[str, Path]]:
    restore_contracts(root, kind="project")
    projects: list[tuple[str, Path]] = []
    for path in sorted(_examples_dir(root).glob("*.project.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        name = str(data.get("name") or path.name.removesuffix(".project.yaml"))
        projects.append((name, path))
    return projects




def _allowed_exit_codes(command: str) -> set[int]:
    if command in {"project_doctor", "project_diff"}:
        return {0, 1, 2}
    return {0, 2}


def _run_runtime_command(
    root: Path,
    command: str,
    project_path: Path | None = None,
) -> dict[str, Any]:
    if command not in {
        "project_list",
        "project_info",
        "project_status",
        "project_events",
        "project_doctor",
        "project_diff",
    }:
        raise ValueError(f"unsupported project readonly command: {command}")

    selector = ("--app", project_path) if project_path is not None else None
    return run_paas_json_required(
        root,
        command,
        selector=selector,
        allowed_exit_codes=_allowed_exit_codes(command),
    )


def _resolve_project_namespace(doc: dict[str, Any]) -> str:
    namespace = doc.get("namespace")
    if isinstance(namespace, dict) and namespace.get("name"):
        return str(namespace["name"])
    scope = str(doc.get("scope") or "project")
    name = str(doc.get("name") or "unknown")
    return f"platform-{name}" if scope == "platform" else f"project-{name}"


def _project_app_names_from_contract(project_path: Path, doc: dict[str, Any]) -> list[str]:
    names: list[str] = []
    for app_entry in doc.get("apps") or []:
        if not isinstance(app_entry, dict):
            continue
        if isinstance(app_entry.get("name"), str):
            names.append(app_entry["name"])
            continue
        ref = app_entry.get("ref")
        if not isinstance(ref, str) or not ref:
            continue

        ref_path = Path(ref)
        candidates = [ref_path]
        if not ref_path.is_absolute():
            candidates.extend([
                project_path.parent / ref_path,
                project_path.parents[2] / ref_path if len(project_path.parents) > 2 else project_path.parent / ref_path,
            ])

        resolved = next((candidate for candidate in candidates if candidate.exists()), None)
        if resolved is None:
            names.append(Path(ref).stem.removesuffix(".app"))
            continue

        try:
            app_doc = yaml.safe_load(resolved.read_text(encoding="utf-8"))
        except Exception:
            names.append(resolved.stem.removesuffix(".app"))
            continue

        if isinstance(app_doc, dict) and isinstance(app_doc.get("name"), str):
            names.append(app_doc["name"])
        else:
            names.append(resolved.stem.removesuffix(".app"))

    return names


def _project_status_fallback(doc: dict[str, Any], project_path: Path) -> dict[str, Any]:
    return {
        "name": doc.get("name"),
        "namespace": _resolve_project_namespace(doc),
        "scope": doc.get("scope", "project"),
        "contract": str(project_path.resolve()),
        "apps": _project_app_names_from_contract(project_path, doc),
        "warnings": ["Live project status is not available"],
        "deployments": [],
        "pods": [],
        "services": [],
        "ingresses": [],
        "pvcs": [],
        "status": "unknown",
    }


def _direct_project_info(root: Path, project_path: Path) -> dict[str, Any]:
    doc = _load_yaml(project_path)

    try:
        status_payload = _run_runtime_command(root, "project_status", project_path)
    except Exception as exc:
        status_payload = _project_status_fallback(doc, project_path)
        status_payload["warnings"] = [f"Unable to resolve live project status via control-plane runtime helper: {exc}"]

    warnings = status_payload.get("warnings", [])
    if not isinstance(warnings, list):
        warnings = [str(warnings)]

    services_cfg = doc.get("services") if isinstance(doc.get("services"), dict) else {}

    return {
        "name": doc.get("name"),
        "displayName": doc.get("displayName"),
        "description": doc.get("description"),
        "namespace": _resolve_project_namespace(doc),
        "scope": doc.get("scope", "project"),
        "contract": str(project_path.resolve()),
        "apps": _project_app_names_from_contract(project_path, doc),
        "services": {
            svc: cfg.get("mode", "none")
            for svc, cfg in services_cfg.items()
            if isinstance(cfg, dict)
        },
        "quotas": doc.get("quotas"),
        "telemetry": doc.get("telemetry"),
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


def _contract_project_list(root: Path) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for name, path in list_project_contracts(root):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        namespace = data.get("namespace") or {}
        namespace_name = namespace.get("name") if isinstance(namespace, dict) else None
        items.append(
            {
                "name": namespace_name or name,
                "scope": data.get("scope", "project"),
                "projectName": name,
                "creationTimestamp": None,
                "warnings": [],
            }
        )
    items.sort(key=lambda item: str(item.get("name") or ""))
    return {"items": items}


def list_projects_json(root: Path) -> dict[str, Any]:
    restore_contracts(root, kind="project")
    contract_payload = _contract_project_list(root)
    contract_items = contract_payload.get("items") if isinstance(contract_payload, dict) else []
    
    # Map contract projects by their project name
    project_map = {item["projectName"]: item for item in contract_items}

    warnings: list[str] = []
    try:
        runtime_payload = _run_runtime_command(root, "project_list")
        runtime_items = runtime_payload.get("items") if isinstance(runtime_payload, dict) else []
        raw_warnings = runtime_payload.get("warnings") if isinstance(runtime_payload, dict) else []
        if isinstance(raw_warnings, list):
            warnings.extend(str(item) for item in raw_warnings)
            
        # Merge live k3s data (like creationTimestamp) into the contract-defined items
        for runtime_item in runtime_items:
            proj_name = runtime_item.get("projectName")
            if proj_name and proj_name in project_map:
                project_map[proj_name]["creationTimestamp"] = runtime_item.get("creationTimestamp")
                project_map[proj_name]["scope"] = runtime_item.get("scope") or project_map[proj_name]["scope"]
            elif proj_name:
                # Discovered a namespace in K3s that isn't in the registry
                project_map[proj_name] = runtime_item
                
    except Exception as exc:
        warnings.append(f"Unable to resolve live project list via control-plane runtime helper: {exc}")
        
    merged_items = list(project_map.values())
    merged_items.sort(key=lambda item: str(item.get("name") or ""))

    return {"items": merged_items, "warnings": warnings}


def project_info_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _direct_project_info(root, project_path)


def project_status_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _run_runtime_command(root, "project_status", project_path)


def project_events_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _run_runtime_command(root, "project_events", project_path)


def project_doctor_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _run_runtime_command(root, "project_doctor", project_path)


def project_diff_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _run_runtime_command(root, "project_diff", project_path)
