from __future__ import annotations

import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from ._runtime import safe_path_under_root
from .contract_validation import ValidationResult, validate_contract_file
from .contract_registry import get_contract_record, list_contract_records, materialize_contract_record, registry_enabled, upsert_contract_file


@dataclass(frozen=True)
class ProjectAppRefResult:
    success: bool
    project_name: str
    project_path: str
    app_ref: str
    yaml_text: str
    validation: ValidationResult
    warnings: list[str]


def _load_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"project contract must be a YAML object: {path}")
    return data


def _materialize_referenced_apps(root: Path, project_path: Path) -> None:
    """Refresh the apps of a project: another process may have changed them in the database."""
    apps = _load_yaml(project_path).get("apps") or []
    files = {Path(app["ref"]).name for app in apps if isinstance(app, dict) and isinstance(app.get("ref"), str)}
    if files:
        for record in list_contract_records("app"):
            if Path(str(record["path"])).name in files:
                materialize_contract_record(root, record)


def find_project_contract(root: Path, project_name: str) -> Path:
    if registry_enabled():
        record = get_contract_record("project", project_name)
        if record is None:
            raise FileNotFoundError(f"project contract not found for project: {project_name}")
        project_path = materialize_contract_record(root, record)
        _materialize_referenced_apps(root, project_path)
        return project_path

    examples = root / "infra/platform-contract/examples"
    for path in sorted(examples.glob("*.project.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        if data.get("name") == project_name:
            return path

    fallback = examples / f"project-{project_name}.project.yaml"
    if fallback.exists():
        return fallback

    raise FileNotFoundError(f"project contract not found for project: {project_name}")

def resolve_project_namespace(root: Path, project_name: str) -> str:
    project_path = find_project_contract(root, project_name)
    project = _load_yaml(project_path)

    namespace = project.get("namespace")
    if isinstance(namespace, dict) and isinstance(namespace.get("name"), str) and namespace["name"].strip():
        return namespace["name"].strip()

    scope = str(project.get("scope") or "project")
    return f"platform-{project_name}" if scope == "platform" else f"project-{project_name}"


def project_contains_app(root: Path, project_name: str, app_name: str, app_ref: str | None = None) -> bool:
    project_path = find_project_contract(root, project_name)
    project = _load_yaml(project_path)
    apps = project.get("apps") or []

    if not isinstance(apps, list):
        raise ValueError("project apps must be a list")

    for item in apps:
        if not isinstance(item, dict):
            continue
        if item.get("name") == app_name:
            return True
        ref = item.get("ref")
        if isinstance(ref, str):
            if app_ref and ref == app_ref:
                return True
            if ref.endswith(f"/{app_name}.app.yaml") or ref == f"{app_name}.app.yaml":
                return True

    return False

def add_app_ref_to_project_contract(
    input_data: dict[str, Any],
    root: Path,
    write: bool = False,
) -> ProjectAppRefResult:
    app_ref = str(input_data.get("appRef") or "").strip()
    if not app_ref:
        raise ValueError("appRef is required")

    project_path_raw = input_data.get("projectPath")
    project_name_raw = input_data.get("projectName")

    if project_path_raw:
        raw = Path(str(project_path_raw))
        if not raw.is_absolute():
            raw = root / raw
        project_path = safe_path_under_root(root, raw)
    elif project_name_raw:
        project_path = find_project_contract(root, str(project_name_raw))
    else:
        raise ValueError("projectName or projectPath is required")

    if not project_path.exists():
        raise FileNotFoundError(f"project contract not found: {project_path}")

    project = _load_yaml(project_path)
    project_name = str(project.get("name") or project_name_raw or project_path.stem)

    apps = project.get("apps")
    if apps is None:
        apps = []
    if not isinstance(apps, list):
        raise ValueError("project apps must be a list")

    warnings: list[str] = []
    already_present = False
    for item in apps:
        if isinstance(item, dict) and item.get("ref") == app_ref:
            already_present = True
            break

    if already_present:
        warnings.append(f"app ref already present: {app_ref}")
    else:
        apps.append({"ref": app_ref})

    project["apps"] = apps
    yaml_text = yaml.safe_dump(
        project,
        sort_keys=False,
        allow_unicode=True,
        width=120,
    )

    if write:
        project_path.write_text(yaml_text, encoding="utf-8")
        upsert_contract_file(root, "project", project_name, project_path)
        validation = validate_contract_file(project_path, "project", root)
    else:
        with tempfile.TemporaryDirectory(prefix="paas-control-plane-project-") as tmp:
            temp_path = Path(tmp) / project_path.name
            temp_path.write_text(yaml_text, encoding="utf-8")
            validation = validate_contract_file(temp_path, "project", root)

    return ProjectAppRefResult(
        success=validation.valid,
        project_name=project_name,
        project_path=str(project_path),
        app_ref=app_ref,
        yaml_text=yaml_text,
        validation=validation,
        warnings=warnings,
    )



def _project_app_ref_matches(item: Any, app_name: str) -> bool:
    if not isinstance(item, dict):
        return False

    if item.get("name") == app_name:
        return True

    ref = item.get("ref")
    if not isinstance(ref, str) or not ref:
        return False

    ref_name = Path(ref).name
    return ref_name == f"{app_name}.app.yaml" or ref == f"{app_name}.app.yaml" or ref.endswith(f"/{app_name}.app.yaml")


def remove_app_refs_for_app(root: Path, app_name: str) -> list[str]:
    updated_projects: list[str] = []

    for record in list_contract_records("project"):
        project_name = str(record["name"])
        project_path = materialize_contract_record(root, record)
        project = _load_yaml(project_path)

        apps = project.get("apps")
        if apps is None:
            continue
        if not isinstance(apps, list):
            raise ValueError(f"project apps must be a list: {project_name}")

        kept_apps = [item for item in apps if not _project_app_ref_matches(item, app_name)]
        if len(kept_apps) == len(apps):
            continue

        project["apps"] = kept_apps
        yaml_text = yaml.safe_dump(
            project,
            sort_keys=False,
            allow_unicode=True,
            width=120,
        )
        project_path.write_text(yaml_text, encoding="utf-8")
        upsert_contract_file(root, "project", project_name, project_path)
        updated_projects.append(project_name)

    return updated_projects

def project_app_ref_result_dict(result: ProjectAppRefResult) -> dict[str, Any]:
    return {
        "success": result.success,
        "projectName": result.project_name,
        "projectPath": result.project_path,
        "appRef": result.app_ref,
        "yaml": result.yaml_text,
        "validation": {
            "valid": result.validation.valid,
            "kind": result.validation.kind,
            "path": result.validation.path,
            "errors": result.validation.errors,
            "warnings": result.validation.warnings,
            "output": result.validation.output,
        },
        "warnings": result.warnings,
    }
