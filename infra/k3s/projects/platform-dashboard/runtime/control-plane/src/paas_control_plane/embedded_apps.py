"""Apps written in the contract of their project, instead of having a contract of their own.

Readers get the app as a file in .paas/embedded, completed like render-project-bundle.py does.
The project contract stays the only source: a new version of the app is written back to it."""
from __future__ import annotations

from pathlib import Path
from typing import Any, Iterator

import yaml

from .contract_registry import (
    _write_file, list_contract_records, materialize_contract_record, registry_enabled, save_contract,
)

INHERITED = ("namespace", "scope", "partOf")


def _folder(root: Path) -> Path:
    return root / ".paas" / "embedded"


def is_embedded(root: Path, contract_path: Path) -> bool:
    return contract_path.resolve().parent == _folder(root).resolve()


def bundle_options(root: Path, contract_path: Path) -> list[str]:
    """The project owns the namespace, its quotas and its network rules."""
    return ["--skip-namespace-resources"] if is_embedded(root, contract_path) else []


def project_contract_paths(root: Path) -> list[Path]:
    if registry_enabled():
        return [materialize_contract_record(root, record) for record in list_contract_records("project")]
    return sorted((root / "infra" / "platform-contract" / "examples").glob("*.project.yaml"))


def _projects(root: Path) -> Iterator[tuple[Path, dict[str, Any]]]:
    for path in project_contract_paths(root):
        try:
            doc = yaml.safe_load(path.read_text(encoding="utf-8"))
        except (OSError, yaml.YAMLError):
            continue
        if isinstance(doc, dict) and isinstance(doc.get("apps"), list):
            yield path, doc


def _entries(project: dict[str, Any]) -> Iterator[dict[str, Any]]:
    for entry in project["apps"]:
        if isinstance(entry, dict) and "ref" not in entry and isinstance(entry.get("name"), str) and entry.get("image"):
            yield entry


def _write(root: Path, project: dict[str, Any], entry: dict[str, Any]) -> Path:
    name, scope = str(project.get("name")), str(project.get("scope") or "project")
    namespace = (project.get("namespace") or {}).get("name") or f"{'platform' if scope == 'platform' else 'project'}-{name}"
    app = {"partOf": name, **entry, "namespace": namespace, "scope": scope}
    if Path(entry["name"]).name != entry["name"]:
        raise ValueError(f"invalid app name: {entry['name']}")
    path = _folder(root) / f"{entry['name']}.app.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    _write_file(path, yaml.safe_dump(app, sort_keys=False, allow_unicode=True))
    return path


def find_embedded_app(root: Path, app_name: str) -> Path | None:
    for _, project in _projects(root):
        for entry in _entries(project):
            if entry["name"] == app_name:
                return _write(root, project, entry)
    return None


def list_embedded_apps(root: Path) -> list[tuple[str, Path]]:
    return [(entry["name"], _write(root, project, entry)) for _, project in _projects(root) for entry in _entries(project)]


def save_app_contract(root: Path, name: str, contract_path: Path, yaml_text: str) -> None:
    """Records a new version of an app where its contract lives."""
    if not is_embedded(root, contract_path):
        save_contract(root, "app", name, contract_path, yaml_text)
        return

    app = yaml.safe_load(yaml_text)
    for path, project in _projects(root):
        for entry in _entries(project):
            if entry["name"] != name:
                continue
            updated = {key: value for key, value in app.items() if key not in INHERITED or key in entry}
            project["apps"] = [updated if item is entry else item for item in project["apps"]]
            save_contract(root, "project", str(project["name"]), path,
                          yaml.safe_dump(project, sort_keys=False, allow_unicode=True, width=120))
            _write_file(contract_path, yaml_text)
            return
    raise FileNotFoundError(f"app contract not found for app: {name}")
