from __future__ import annotations

import os
import re
import tempfile
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

import yaml

from ._runtime import safe_path_under_root
from .app_readonly import list_app_contracts
from .embedded_apps import find_embedded_app
from .contract_validation import ValidationResult, validate_contract_file
from .contract_registry import get_contract_record, registry_enabled, save_contract
from .project_contract import project_contains_app, resolve_project_namespace
from .project_readonly import list_project_contracts

APP_NAME_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")


@dataclass(frozen=True)
class AppContractCreateResult:
    success: bool
    name: str
    namespace: str
    contract_path: str | None
    yaml_text: str
    validation: ValidationResult
    warnings: list[str]


def _string(data: dict[str, Any], key: str, default: str = "") -> str:
    value = data.get(key, default)
    if value is None:
        return default
    return str(value)


def _int(data: dict[str, Any], key: str, default: int) -> int:
    value = data.get(key, default)
    if value in (None, ""):
        return default
    return int(value)


def build_app_contract_dict(input_data: dict[str, Any]) -> dict[str, Any]:
    name = _string(input_data, "name").strip()
    if not name:
        raise ValueError("name is required")
    if not APP_NAME_RE.match(name):
        raise ValueError("invalid app name: lowercase letters, digits and dashes only")

    profile = _string(input_data, "profile", "default").strip() or "default"
    source_type = _string(input_data, "sourceType", "image").strip() or "image"
    if source_type not in ("image", "git", "local"):
        raise ValueError("sourceType must be image, git or local")

    port = _int(input_data, "port", 80 if profile == "nginx" else 8080)
    replicas = _int(input_data, "replicas", 1)
    namespace = _string(input_data, "namespace").strip()
    project_name = _string(input_data, "projectName").strip()
    if not namespace and project_name:
        namespace = resolve_project_namespace(Path(str(input_data.get("_root"))), project_name)
    if not namespace:
        namespace = f"project-{name}"
    default_host = f"{name}.{os.environ.get('PAAS_DOMAIN') or 'dev.local'}"
    host = _string(input_data, "host", default_host).strip() or default_host

    image = _string(input_data, "image", "").strip()
    if source_type == "git":
        image = "<will-be-set-by-build>"
    elif not image:
        image = "nginx:1.27"

    contract: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "scope": "project",
        "image": image,
        "replicas": replicas,
        "containerName": "app",
        "port": port,
        "service": {
            "port": port,
        },
        "resources": {
            "requests": {
                "cpu": _string(input_data, "cpuRequest", "100m"),
                "memory": _string(input_data, "memoryRequest", "128Mi"),
            },
            "limits": {
                "cpu": _string(input_data, "cpuLimit", "500m"),
                "memory": _string(input_data, "memoryLimit", "512Mi"),
            },
        },
        "healthPath": "/",
        "readinessProbe": {
            "httpGet": {
                "path": "/",
                "port": port,
            },
        },
        "livenessProbe": {
            "httpGet": {
                "path": "/",
                "port": port,
            },
        },
        "ingress": {
            "host": host,
            "className": "traefik",
        },
    }

    if source_type == "git":
        repo = _string(input_data, "repo").strip()
        registry = _string(input_data, "registry").strip()
        if not repo:
            raise ValueError("repo is required for git source")
        if not registry:
            raise ValueError("registry is required for git source")

        contract["source"] = {
            "type": "git",
            "repo": repo,
            "ref": _string(input_data, "ref", "main"),
            "dockerfile": _string(input_data, "dockerfile", "Dockerfile"),
            "context": _string(input_data, "context", "."),
            "registry": registry,
        }
    elif source_type == "local":
        source: dict[str, str] = {"type": "local"}
        dockerfile = _string(input_data, "dockerfile", "Dockerfile")
        registry = _string(input_data, "registry")
        if dockerfile and dockerfile != "Dockerfile":
            source["dockerfile"] = dockerfile
        if registry:
            source["registry"] = registry
        contract["source"] = source

    if profile == "nginx":
        contract["extraVolumes"] = [
            {"name": "nginx-cache", "emptyDir": {}},
            {"name": "nginx-run", "emptyDir": {}},
        ]
        contract["extraVolumeMounts"] = [
            {"name": "nginx-cache", "mountPath": "/var/cache/nginx"},
            {"name": "nginx-run", "mountPath": "/run"},
        ]

    return contract


def build_app_contract_yaml(input_data: dict[str, Any], root: Path | None = None) -> str:
    enriched = dict(input_data)
    if root is not None:
        enriched["_root"] = str(root)
    return yaml.safe_dump(
        build_app_contract_dict(enriched),
        sort_keys=False,
        allow_unicode=True,
        width=120,
    )


def _host(app: Any) -> str | None:
    ingress = app.get("ingress") if isinstance(app, dict) else None
    return ingress.get("host") if isinstance(ingress, dict) else None


def _app_using_host(root: Path, host: str, except_app: str) -> str | None:
    """Two apps with the same host would receive each other's visitors."""
    apps = [path for _, path in list_app_contracts(root)]
    projects = [path for _, path in list_project_contracts(root)]
    for path in apps + projects:
        try:
            doc = yaml.safe_load(path.read_text(encoding="utf-8"))
        except (OSError, yaml.YAMLError):
            continue
        if not isinstance(doc, dict):
            continue
        for app in [doc] if path in apps else doc.get("apps") or []:
            if _host(app) == host and app.get("name") != except_app:
                return str(app.get("name"))
    return None


def create_app_contract(
    input_data: dict[str, Any],
    root: Path,
    output_path: str | Path | None = None,
    write: bool = False,
) -> AppContractCreateResult:
    yaml_text = build_app_contract_yaml(input_data, root)
    contract = yaml.safe_load(yaml_text)
    name = str(contract["name"])
    namespace = str(contract["namespace"])

    project_name = _string(input_data, "projectName").strip()
    if project_name and project_contains_app(root, project_name, name):
        raise FileExistsError(f'app "{name}" already exists in project "{project_name}"')

    if find_embedded_app(root, name):
        raise FileExistsError(f'app "{name}" already exists')

    # Validate first: an invalid contract must not be stored, or its name would be taken.
    with tempfile.TemporaryDirectory(prefix="paas-control-plane-app-") as tmp:
        target = Path(tmp) / f"{name}.app.yaml"
        target.write_text(yaml_text, encoding="utf-8")
        validation = validate_contract_file(target, "app", root)

    host = _host(contract)
    other = _app_using_host(root, host, name) if host else None
    if other:
        message = f"ingress.host: {host} is already used by app {other}"
        validation = replace(validation, valid=False, errors=[*validation.errors, message])

    if write and validation.valid:
        raw_target = Path(output_path) if output_path else root / "infra/platform-contract/examples" / f"{name}.app.yaml"
        raw_target = raw_target if raw_target.is_absolute() else root / raw_target
        target = safe_path_under_root(root, raw_target)
        target.parent.mkdir(parents=True, exist_ok=True)
        if registry_enabled():
            if get_contract_record("app", name) is not None:
                raise FileExistsError(f'app "{name}" already exists')
        elif target.exists():
            raise FileExistsError(f"app contract already exists: {target}")

        save_contract(root, "app", name, target, yaml_text)
        return AppContractCreateResult(
            success=validation.valid,
            name=name,
            namespace=namespace,
            contract_path=str(target),
            yaml_text=yaml_text,
            validation=validation,
            warnings=[],
        )

    return AppContractCreateResult(
        success=validation.valid,
        name=name,
        namespace=namespace,
        contract_path=None,
        yaml_text=yaml_text,
        validation=validation,
        warnings=[],
    )


def app_contract_result_dict(result: AppContractCreateResult) -> dict[str, Any]:
    return {
        "success": result.success,
        "name": result.name,
        "namespace": result.namespace,
        "contractPath": result.contract_path,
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
