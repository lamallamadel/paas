from __future__ import annotations

import os
import re
import yaml
from pathlib import Path
from typing import Any

from . import file_buckets
from .project_contract import find_project_contract
from .contract_registry import save_contract
from .service_needs import rules

SERVICE_CATEGORIES: dict[str, dict[str, Any]] = {
    "postgres": {
        "category": "database",
        "label": "PostgreSQL",
        "icon": "DB",
        "defaultPort": 5432,
        "connectionVars": ["DATABASE_URL", "POSTGRES_HOST", "POSTGRES_PORT", "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD"],
    },
    "redis": {
        "category": "cache",
        "label": "Redis",
        "icon": "CA",
        "defaultPort": 6379,
        "connectionVars": ["REDIS_URL", "REDIS_HOST", "REDIS_PORT"],
    },
    "s3": {
        "category": "storage",
        "label": "Object storage",
        "icon": "S3",
        "defaultPort": 443,
        "connectionVars": ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY"],
    },
    "nats": {
        "category": "messaging",
        "label": "NATS",
        "icon": "MQ",
        "defaultPort": 4222,
        "connectionVars": ["NATS_URL", "NATS_HOST", "NATS_PORT"],
    },
    "keycloak": {
        "category": "auth",
        "label": "Keycloak",
        "icon": "KC",
        "defaultPort": 8080,
        "connectionVars": ["KEYCLOAK_URL", "KEYCLOAK_REALM", "KEYCLOAK_CLIENT_ID", "KEYCLOAK_CLIENT_SECRET", "KEYCLOAK_ISSUER"],
    },
}



VARIABLE_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")

# Services that run outside the project. All the others are dedicated to one project:
# the databases of the platform also hold its own data, under a single account.
HOSTED_SERVICES = ("keycloak", "s3")


def _resolve_project_app_ref(root: Path, project_path: Path, ref: str) -> Path | None:
    """A reference starts either from the root of the repository or from the project contract."""
    for candidate in (root / ref, project_path.parent / ref):
        if candidate.exists():
            return candidate
    return None


def _project_apps(root: Path, project_path: Path, doc: dict[str, Any]) -> list[tuple[Path | None, dict[str, Any]]]:
    """Apps of the project, with the contract of the ones that have their own."""
    apps: list[tuple[Path | None, dict[str, Any]]] = []
    for entry in doc.get("apps") or []:
        if not isinstance(entry, dict):
            continue
        if not isinstance(entry.get("ref"), str):
            if entry.get("name"):
                apps.append((None, entry))
            continue
        path = _resolve_project_app_ref(root, project_path, entry["ref"])
        try:
            app = yaml.safe_load(path.read_text(encoding="utf-8")) if path else None
        except (OSError, yaml.YAMLError):
            app = None
        if isinstance(app, dict):
            apps.append((path, app))
    return apps


def _service_attached_apps(root: Path, project_path: Path, doc: dict[str, Any], service_type: str) -> list[str]:
    return [str(app.get("name") or "unknown") for _, app in _project_apps(root, project_path, doc)
            if service_type in rules.connected_services(app)]


def _find_app(root: Path, project_path: Path, doc: dict[str, Any], app_name: str) -> tuple[Path | None, dict[str, Any]] | None:
    """The contract to change: the one of the project (None) or the one of the app."""
    return next((item for item in _project_apps(root, project_path, doc) if item[1].get("name") == app_name), None)


def _save_app(root: Path, project_path: Path, doc: dict[str, Any], app_path: Path | None, app: dict[str, Any]) -> None:
    kind, path, content = ("project", project_path, doc) if app_path is None else ("app", app_path, app)
    save_contract(root, kind, str(content["name"]), path,
                  yaml.safe_dump(content, sort_keys=False, default_flow_style=False, allow_unicode=True))


def service_info_json(root: Path, project_name: str, service_type: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    try:
        doc = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    except Exception as exc:
        return {"success": False, "project": project_name, "error": f"Failed to load project contract: {exc}"}

    if not isinstance(doc, dict):
        return {"success": False, "project": project_name, "error": f"Invalid project contract: {project_path}"}

    actual_project_name = str(doc.get("name") or project_name)
    namespace_cfg = doc.get("namespace") if isinstance(doc.get("namespace"), dict) else {}
    namespace = str(namespace_cfg.get("name") or f"project-{actual_project_name}")

    services_cfg = doc.get("services") if isinstance(doc.get("services"), dict) else {}
    svc_cfg = services_cfg.get(service_type)

    if not isinstance(svc_cfg, dict) or svc_cfg.get("mode", "none") == "none":
        return {
            "success": False,
            "project": actual_project_name,
            "error": f"Service '{service_type}' is not configured for project '{actual_project_name}'",
        }

    mode = str(svc_cfg.get("mode") or "none")
    meta = SERVICE_CATEGORIES.get(service_type, {})
    default_port = meta.get("defaultPort", 0)

    payload: dict[str, Any] = {
        "name": service_type,
        "projectName": actual_project_name,
        "namespace": namespace,
        "category": meta.get("category", "unknown"),
        "label": meta.get("label", service_type),
        "icon": meta.get("icon", "??"),
        "mode": mode,
        "connectionVars": meta.get("connectionVars", []),
        "warnings": [],
        "status": "configured" if mode == "shared" else "unknown",
        "connection": {},
        "config": svc_cfg.get(mode, {}),
        "resources": {},
        "storage": None,
        "image": None,
        "pods": [],
        "attachedApps": _service_attached_apps(root, project_path, doc, service_type),
        "allApps": [str(app["name"]) for _, app in _project_apps(root, project_path, doc)],
    }

    if mode == "dedicated":
        dedicated = svc_cfg.get("dedicated") if isinstance(svc_cfg.get("dedicated"), dict) else {}
        svc_name = f"{actual_project_name}-{service_type}"
        host = f"{svc_name}.{namespace}.svc.cluster.local"
        payload["image"] = dedicated.get("image")
        payload["storage"] = dedicated.get("storage")
        payload["resources"] = dedicated.get("resources", {})
        payload["connection"] = {
            "host": host,
            "port": default_port,
            "secretName": f"{actual_project_name}-db-credentials" if service_type == "postgres" else f"{actual_project_name}-{service_type}-credentials",
            "internalUrl": f"{host}:{default_port}",
        }
        return payload

    shared = svc_cfg.get("shared") if isinstance(svc_cfg.get("shared"), dict) else {}
    host = shared.get("host", f"{service_type}.platform-shared.svc.cluster.local")
    payload["connection"] = {
        "host": host,
        "port": default_port,
        "secretName": shared.get("secretName", f"{actual_project_name}-db-credentials" if service_type == "postgres" else f"{actual_project_name}-{service_type}-credentials"),
        "internalUrl": f"{host}:{default_port}",
    }

    if service_type == "postgres":
        payload["connection"]["database"] = shared.get("database", actual_project_name)
    if service_type == "s3":
        payload["connection"].update(host=None, port=None, internalUrl=None,
                                     endpoint=shared.get("endpoint"), bucket=shared.get("bucket"))

    return payload


def object_storage_defaults(project_name: str) -> dict[str, str]:
    """Bucket of a project in the provider's S3 storage. Empty when the environment has none."""
    endpoint, region = os.environ.get("PAAS_S3_ENDPOINT"), os.environ.get("PAAS_S3_REGION")
    if not endpoint or not region:
        return {}
    # Bucket names are shared by all the customers of the provider: the domain makes ours unique.
    prefix = (os.environ.get("PAAS_DOMAIN") or "dev.local").replace(".", "-")
    return {"endpoint": endpoint, "region": region, "bucket": f"{prefix}-{project_name}",
            "secretName": f"{project_name}-s3-credentials"}


def add_service_json(
    root: Path,
    project_name: str,
    service_type: str,
    mode: str,
    options: list[str] | None = None,
) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    try:
        doc = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    except Exception as e:
        return {"success": False, "error": f"Failed to load project contract: {e}"}

    if service_type not in SERVICE_CATEGORIES:
        return {"success": False, "error": f"Unknown service type: {service_type}"}

    services = doc.setdefault("services", {})
    existing = services.get(service_type, {})
    if existing.get("mode", "none") != "none":
        return {"success": False, "error": f"Service '{service_type}' already configured as {existing['mode']}"}

    if mode not in ("shared", "dedicated"):
        return {"success": False, "error": f"Invalid mode: {mode}. Use 'shared' or 'dedicated'"}

    error = None
    if mode != ("shared" if service_type in HOSTED_SERVICES else "dedicated"):
        error = (f"'{service_type}' runs outside the project: use the 'shared' mode" if service_type in HOSTED_SERVICES
                 else f"'{service_type}' is dedicated to each project: use the 'dedicated' mode")
    elif service_type == "s3":
        if not object_storage_defaults(project_name):
            error = "This environment has no object storage: set PAAS_S3_ENDPOINT and PAAS_S3_REGION"
        elif len(object_storage_defaults(project_name)["bucket"]) > 63:
            error = "The project name is too long for a bucket name (63 characters with the domain)"
    if error:
        return {"success": False, "error": error}

    extra_cfg: dict[str, str] = {}
    for arg in (options or []):
        if "=" in arg:
            k, v = arg.split("=", 1)
            extra_cfg[k.lstrip("-")] = v

    svc_entry: dict[str, Any] = {"mode": mode}

    if mode == "shared":
        shared: dict[str, str] = {}
        if service_type == "s3":
            defaults = object_storage_defaults(project_name)
            if "bucket" not in extra_cfg and file_buckets.pool():
                bucket = file_buckets.assign(root, project_name)
                if not bucket:
                    return {"success": False, "error": "no bucket is free: an administrator must add some to the pool"}
                defaults.update(bucket=bucket, secretName=file_buckets.SECRET)
            shared = {key: extra_cfg.get(key, value) for key, value in defaults.items()}
        elif service_type == "keycloak":
            shared["host"] = extra_cfg.get("host", "auth.platform-shared.svc")
            shared["secretName"] = extra_cfg.get("secretName", f"{project_name}-keycloak-credentials")
            svc_entry["realm"] = {
                "name": extra_cfg.get("realm", project_name),
                "displayName": extra_cfg.get("displayName", project_name.replace("-", " ").title()),
            }
        svc_entry["shared"] = shared
    elif mode == "dedicated":
        defaults = {
            "postgres": {"image": "postgres:16-alpine", "storage": "5Gi"},
            "redis": {"image": "redis:7.4-alpine", "storage": "1Gi"},
            "nats": {"image": "nats:2.10-alpine", "storage": "1Gi"},
        }
        svc_defaults = defaults.get(service_type, {})
        dedicated: dict[str, Any] = {
            "image": extra_cfg.get("image", svc_defaults.get("image", "")),
            "storage": extra_cfg.get("storage", svc_defaults.get("storage", "5Gi")),
        }
        preset = extra_cfg.get("preset", "small")
        presets = {
            "small": {"requests": {"cpu": "100m", "memory": "128Mi"}, "limits": {"cpu": "500m", "memory": "512Mi"}},
            "medium": {"requests": {"cpu": "250m", "memory": "256Mi"}, "limits": {"cpu": "1000m", "memory": "1Gi"}},
            "large": {"requests": {"cpu": "500m", "memory": "512Mi"}, "limits": {"cpu": "2000m", "memory": "2Gi"}},
        }
        dedicated["resources"] = presets.get(preset, presets["small"])
        svc_entry["dedicated"] = dedicated

    services[service_type] = svc_entry
    save_contract(root, "project", project_name, project_path, yaml.safe_dump(doc, sort_keys=False, default_flow_style=False))

    return {
        "success": True,
        "service": service_type,
        "mode": mode,
        "project": project_name,
        "contractPath": str(project_path),
    }


def remove_service_json(root: Path, project_name: str, service_type: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    try:
        doc = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    except Exception as e:
        return {"success": False, "error": f"Failed to load project contract: {e}"}

    services = doc.get("services") or {}
    svc_cfg = services.get(service_type)
    if not svc_cfg or svc_cfg.get("mode", "none") == "none":
        return {"success": False, "error": f"Service '{service_type}' is not configured"}

    attached_apps = _service_attached_apps(root, project_path, doc, service_type)

    if attached_apps:
        return {
            "success": False,
            "error": f"Cannot remove service '{service_type}': still attached to apps: {', '.join(attached_apps)}",
            "attachedApps": attached_apps,
        }

    services[service_type] = {"mode": "none"}
    save_contract(root, "project", project_name, project_path, yaml.safe_dump(doc, sort_keys=False, default_flow_style=False))

    return {
        "success": True,
        "service": service_type,
        "project": project_name,
        "contractPath": str(project_path),
    }


def _connect(app: dict[str, Any], service: str, variables: dict[str, str], values: dict[str, str]) -> str | None:
    """Declares the need of the app. Returns what is wrong."""
    others = [item for item in app.get("requires") or [] if item.get("service") != service]
    app["requires"] = [*others, {"service": service, **({"variables": variables} if variables else {})}]

    # The service replaces the values written by hand.
    kept = [item for item in app.get("env") or [] if item["name"] not in variables or variables[item["name"]] == rules.CUSTOM]
    own = {item["name"]: item for item in kept}
    for name, value in variables.items():
        if value == rules.CUSTOM and values.get(name):
            own[name] = {"name": name, "value": str(values[name])}
        if value == rules.CUSTOM and name not in own and not (app.get("configMapData") or {}).get(name):
            return f"a value is required for {name}"
    app["env"] = list(own.values())
    if not app["env"]:
        del app["env"]

    invalid = [name for name in variables if not VARIABLE_NAME.fullmatch(name)]
    if invalid:
        return f"{invalid[0]!r} is not the name of a variable"
    errors = rules.contract_errors(app)
    return errors[0].removeprefix("- ") if errors else None


def attach_service_json(
    root: Path,
    project_name: str,
    service_type: str,
    app_name: str,
    alias: str | None = None,
    theme: dict[str, Any] | None = None,
    variables: dict[str, str] | None = None,
    values: dict[str, str] | None = None,
) -> dict[str, Any]:
    """With variables, {name read by the app: value of the service}, the app declares its need."""
    project_path = find_project_contract(root, project_name)
    try:
        doc = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    except Exception as e:
        return {"success": False, "error": f"Failed to load project contract: {e}"}

    svc_cfg = (doc.get("services") or {}).get(service_type)
    if not svc_cfg or svc_cfg.get("mode", "none") == "none":
        return {"success": False, "error": f"Service '{service_type}' is not configured in project '{project_name}'"}

    found = _find_app(root, project_path, doc, app_name)
    if found is None:
        return {"success": False, "error": f"App '{app_name}' not found in project '{project_name}'"}
    app_path, app = found

    if variables is not None:
        error = _connect(app, service_type, variables, values or {})
        if error:
            return {"success": False, "error": error}
    elif service_type in rules.connected_services(app):
        return {"success": False, "error": f"Service '{service_type}' is already attached to '{app_name}'"}
    else:
        entry: dict[str, Any] = {"service": service_type}
        if alias:
            entry["as"] = alias
        if theme and theme.get("login"):
            entry["params"] = {"theme": {"login": theme["login"]}}
        app["attachedServices"] = [*(app.get("attachedServices") or []), entry]

    _save_app(root, project_path, doc, app_path, app)
    return {"success": True, "service": service_type, "app": app_name, "alias": alias, "project": project_name}


def detach_service_json(
    root: Path,
    project_name: str,
    service_type: str,
    app_name: str,
) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    try:
        doc = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    except Exception as e:
        return {"success": False, "error": f"Failed to load project contract: {e}"}

    found = _find_app(root, project_path, doc, app_name)
    if found is None:
        return {"success": False, "error": f"App '{app_name}' not found in project '{project_name}'"}
    app_path, app = found
    if service_type not in rules.connected_services(app):
        return {"success": False, "error": f"Service '{service_type}' is not attached to '{app_name}'"}

    for field in ("requires", "attachedServices"):
        kept = [item for item in app.get(field) or [] if item.get("service") != service_type]
        app.pop(field, None)
        if kept:
            app[field] = kept

    _save_app(root, project_path, doc, app_path, app)
    return {"success": True, "service": service_type, "app": app_name, "project": project_name}
