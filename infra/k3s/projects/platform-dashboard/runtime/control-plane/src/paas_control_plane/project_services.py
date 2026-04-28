from __future__ import annotations

import json
import os
import subprocess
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
        "connectionVars": ["DATABASE_URL", "PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD"],
    },
    "redis": {
        "category": "cache",
        "label": "Redis",
        "icon": "CA",
        "defaultPort": 6379,
        "connectionVars": ["REDIS_URL", "REDIS_HOST", "REDIS_PORT"],
    },
    "minio": {
        "category": "storage",
        "label": "MinIO",
        "icon": "S3",
        "defaultPort": 9000,
        "connectionVars": ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY"],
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


def _timeout_seconds() -> float:
    raw = os.environ.get("PAAS_CONTROL_PLANE_COMMAND_TIMEOUT_MS", "180000")
    try:
        timeout_ms = int(raw)
    except ValueError:
        timeout_ms = 180000
    return max(timeout_ms, 1000) / 1000


def _shell_env(kubeconfig: str) -> dict[str, str]:
    env = dict(os.environ)
    home = env.get("HOME", "/home/ubuntu")
    env["PATH"] = f"{home}/bin:{env.get('PATH', '')}"
    if kubeconfig:
        env["KUBECONFIG"] = kubeconfig
    return env


def _extract_json_object(output: str) -> dict[str, Any]:
    trimmed = output.strip()
    if not trimmed:
        raise ValueError("empty JSON output from paas runtime helper")

    lines = trimmed.splitlines()
    for index in range(len(lines) - 1, -1, -1):
        candidate = "\n".join(lines[index:]).strip()
        if not candidate.startswith("{"):
            continue
        try:
            payload = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        if isinstance(payload, dict):
            return payload

    payload = json.loads(trimmed)
    if not isinstance(payload, dict):
        raise ValueError("runtime helper JSON output must be an object")
    return payload


def _run_service_command(
    root: Path,
    project_name: str,
    command: str,
    extra: list[str],
) -> dict[str, Any]:
    if command not in {
        "service_info",
        "service_add",
        "service_remove",
        "service_attach",
        "service_detach",
    }:
        raise ValueError(f"unsupported project service command: {command}")

    project_path = find_project_contract(root, project_name)
    helper = root / "infra" / "scripts" / "paas" / "paas_json.py"
    if not helper.exists():
        raise FileNotFoundError(f"paas JSON helper not found: {helper}")

    kubeconfig = _kubeconfig(root)
    args = [
        "python3",
        str(helper),
        command,
        "--app",
        str(project_path),
        "--root",
        str(root),
        *extra,
    ]
    if kubeconfig:
        args.extend(["--kubeconfig", kubeconfig])

    result = subprocess.run(
        args,
        cwd=str(root),
        env=_shell_env(kubeconfig),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=_timeout_seconds(),
    )

    combined = "\n".join(part for part in [result.stdout.strip(), result.stderr.strip()] if part)

    try:
        payload = _extract_json_object(result.stdout)
    except Exception:
        payload = {
            "success": False,
            "project": project_name,
            "error": combined or f"paas runtime helper exited with code {result.returncode}",
        }

    return payload


def service_info_json(root: Path, project_name: str, service_type: str) -> dict[str, Any]:
    return _run_service_command(root, project_name, "service_info", [service_type])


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
        elif service_type == "minio":
            shared["endpoint"] = extra_cfg.get("endpoint", "minio.platform-shared.svc:9000")
            shared["bucket"] = extra_cfg.get("bucket", project_name)
            shared["secretName"] = extra_cfg.get("secretName", f"{project_name}-minio-credentials")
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
            "minio": {"image": "minio/minio:latest", "storage": "10Gi"},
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

    attached_apps: list[str] = []
    for app_entry in (doc.get("apps") or []):
        if isinstance(app_entry, dict) and "ref" in app_entry:
            ref_path = Path(app_entry["ref"])
            if not ref_path.is_absolute():
                ref_path = project_path.parent / ref_path
            if ref_path.exists():
                try:
                    app_doc = yaml.safe_load(ref_path.read_text(encoding="utf-8"))
                    if isinstance(app_doc, dict):
                        for att in (app_doc.get("attachedServices") or []):
                            if isinstance(att, dict) and att.get("service") == service_type:
                                attached_apps.append(app_doc.get("name", "unknown"))
                                break
                except Exception:
                    pass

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
        if isinstance(app_entry, dict) and "ref" in app_entry:
            ref_path = Path(app_entry["ref"])
            if not ref_path.is_absolute():
                ref_path = project_path.parent / ref_path
            if ref_path.exists():
                try:
                    candidate = yaml.safe_load(ref_path.read_text(encoding="utf-8"))
                    if isinstance(candidate, dict) and candidate.get("name") == app_name:
                        app_contract_path = ref_path
                        app_doc = candidate
                        break
                except Exception:
                    pass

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
        if isinstance(app_entry, dict) and "ref" in app_entry:
            ref_path = Path(app_entry["ref"])
            if not ref_path.is_absolute():
                ref_path = project_path.parent / ref_path
            if ref_path.exists():
                try:
                    candidate = yaml.safe_load(ref_path.read_text(encoding="utf-8"))
                    if isinstance(candidate, dict) and candidate.get("name") == app_name:
                        app_contract_path = ref_path
                        app_doc = candidate
                        break
                except Exception:
                    pass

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
