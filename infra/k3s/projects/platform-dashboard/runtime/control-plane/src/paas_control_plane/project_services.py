from __future__ import annotations

import os
import yaml
from pathlib import Path
from typing import Any

from .project_contract import find_project_contract
from .contract_registry import upsert_contract_file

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



def _project_app_names(doc: dict[str, Any]) -> list[str]:
    names: list[str] = []
    for app_entry in doc.get("apps") or []:
        if isinstance(app_entry, dict):
            ref = app_entry.get("ref")
            if isinstance(ref, str) and ref:
                names.append(Path(ref).stem.removesuffix(".app"))
    return names


def _resolve_project_app_ref(project_path: Path, ref: str) -> Path | None:
    ref_path = Path(ref)
    candidates = [ref_path]
    if not ref_path.is_absolute():
        candidates.extend([
            project_path.parent / ref_path,
            project_path.parents[2] / ref_path if len(project_path.parents) > 2 else project_path.parent / ref_path,
        ])

    for candidate in candidates:
        if candidate.exists():
            return candidate
    return None


def _service_attached_apps(project_path: Path, doc: dict[str, Any], service_type: str) -> list[str]:
    attached_apps: list[str] = []
    for app_entry in doc.get("apps") or []:
        if not isinstance(app_entry, dict) or not isinstance(app_entry.get("ref"), str):
            continue

        app_path = _resolve_project_app_ref(project_path, app_entry["ref"])
        if app_path is None:
            continue

        try:
            app_doc = yaml.safe_load(app_path.read_text(encoding="utf-8"))
        except Exception:
            continue

        if not isinstance(app_doc, dict):
            continue

        for attached in app_doc.get("attachedServices") or []:
            if isinstance(attached, dict) and attached.get("service") == service_type:
                attached_apps.append(str(app_doc.get("name") or "unknown"))
                break

    return attached_apps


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
        "attachedApps": _service_attached_apps(project_path, doc, service_type),
        "allApps": _project_app_names(doc),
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

    if service_type == "s3":
        error = None
        if mode != "shared":
            error = "Object storage is hosted by the cloud provider: use the 'shared' mode"
        elif not object_storage_defaults(project_name):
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
        if service_type == "postgres":
            shared["host"] = extra_cfg.get("host", "postgres.platform-shared.svc")
            shared["database"] = extra_cfg.get("database", project_name)
            shared["secretName"] = extra_cfg.get("secretName", f"{project_name}-db-credentials")
        elif service_type == "redis":
            shared["host"] = extra_cfg.get("host", "redis.platform-shared.svc")
            shared["secretName"] = extra_cfg.get("secretName", f"{project_name}-redis-credentials")
        elif service_type == "s3":
            shared = {key: extra_cfg.get(key, value) for key, value in object_storage_defaults(project_name).items()}
        elif service_type == "nats":
            shared["host"] = extra_cfg.get("host", "nats.platform-shared.svc")
            shared["secretName"] = extra_cfg.get("secretName", f"{project_name}-nats-credentials")
        elif service_type == "keycloak":
            shared["host"] = extra_cfg.get("host", "keycloak.platform-shared.svc")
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
            "keycloak": {"image": "quay.io/keycloak/keycloak:26.1.4", "storage": "1Gi"},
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
    project_path.write_text(yaml.safe_dump(doc, sort_keys=False, default_flow_style=False), encoding="utf-8")
    upsert_contract_file(root, "project", project_name, project_path)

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

    attached_apps = _service_attached_apps(project_path, doc, service_type)

    if attached_apps:
        return {
            "success": False,
            "error": f"Cannot remove service '{service_type}': still attached to apps: {', '.join(attached_apps)}",
            "attachedApps": attached_apps,
        }

    services[service_type] = {"mode": "none"}
    project_path.write_text(yaml.safe_dump(doc, sort_keys=False, default_flow_style=False), encoding="utf-8")
    upsert_contract_file(root, "project", project_name, project_path)

    return {
        "success": True,
        "service": service_type,
        "project": project_name,
        "contractPath": str(project_path),
    }


def attach_service_json(
    root: Path,
    project_name: str,
    service_type: str,
    app_name: str,
    alias: str | None = None,
    theme: dict[str, Any] | None = None,
) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    try:
        doc = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    except Exception as e:
        return {"success": False, "error": f"Failed to load project contract: {e}"}

    services = doc.get("services") or {}
    svc_cfg = services.get(service_type)
    if not svc_cfg or svc_cfg.get("mode", "none") == "none":
        return {"success": False, "error": f"Service '{service_type}' is not configured in project '{project_name}'"}

    app_contract_path: Path | None = None
    app_doc: dict[str, Any] | None = None
    for app_entry in (doc.get("apps") or []):
        if not isinstance(app_entry, dict) or not isinstance(app_entry.get("ref"), str):
            continue

        ref_path = _resolve_project_app_ref(project_path, app_entry["ref"])
        if ref_path is None:
            continue

        try:
            candidate = yaml.safe_load(ref_path.read_text(encoding="utf-8"))
        except Exception:
            continue

        if isinstance(candidate, dict) and candidate.get("name") == app_name:
            app_contract_path = ref_path
            app_doc = candidate
            break

    if not app_contract_path or not app_doc:
        return {"success": False, "error": f"App '{app_name}' not found in project '{project_name}'"}

    attached = app_doc.setdefault("attachedServices", [])
    for att in attached:
        if isinstance(att, dict) and att.get("service") == service_type:
            return {"success": False, "error": f"Service '{service_type}' is already attached to '{app_name}'"}

    params: dict[str, Any] = {}
    if theme and theme.get("login"):
        params["theme"] = {"login": theme["login"]}

    entry: dict[str, Any] = {"service": service_type}
    if alias:
        entry["as"] = alias
    if params:
        entry["params"] = params

    attached.append(entry)
    app_contract_path.write_text(yaml.safe_dump(app_doc, sort_keys=False, default_flow_style=False), encoding="utf-8")
    upsert_contract_file(root, "app", app_name, app_contract_path)

    return {
        "success": True,
        "service": service_type,
        "app": app_name,
        "alias": alias,
        "project": project_name,
    }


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

    app_contract_path: Path | None = None
    app_doc: dict[str, Any] | None = None
    for app_entry in (doc.get("apps") or []):
        if not isinstance(app_entry, dict) or not isinstance(app_entry.get("ref"), str):
            continue

        ref_path = _resolve_project_app_ref(project_path, app_entry["ref"])
        if ref_path is None:
            continue

        try:
            candidate = yaml.safe_load(ref_path.read_text(encoding="utf-8"))
        except Exception:
            continue

        if isinstance(candidate, dict) and candidate.get("name") == app_name:
            app_contract_path = ref_path
            app_doc = candidate
            break

    if not app_contract_path or not app_doc:
        return {"success": False, "error": f"App '{app_name}' not found in project '{project_name}'"}

    attached = app_doc.get("attachedServices") or []
    new_attached = [a for a in attached if not (isinstance(a, dict) and a.get("service") == service_type)]

    if len(new_attached) == len(attached):
        return {"success": False, "error": f"Service '{service_type}' is not attached to '{app_name}'"}

    if new_attached:
        app_doc["attachedServices"] = new_attached
    else:
        app_doc.pop("attachedServices", None)

    app_contract_path.write_text(yaml.safe_dump(app_doc, sort_keys=False, default_flow_style=False), encoding="utf-8")
    upsert_contract_file(root, "app", app_name, app_contract_path)

    return {
        "success": True,
        "service": service_type,
        "app": app_name,
        "project": project_name,
    }
