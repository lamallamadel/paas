from __future__ import annotations

import base64
from pathlib import Path
from typing import Any

import yaml

from .project_contract import find_project_contract


SAFE_IMAGE_EXTENSIONS: dict[str, str] = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
}


def _as_dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _as_string(value: Any) -> str | None:
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def _safe_repo_path(root: Path, relative_path: str) -> Path | None:
    resolved = (root / relative_path).resolve()
    root_resolved = root.resolve()
    if resolved == root_resolved or root_resolved in resolved.parents:
        return resolved
    return None


def _read_asset_data_url(
    root: Path,
    relative_path: str | None,
    field: str,
    warnings: list[str],
) -> dict[str, str] | None:
    if not relative_path:
        return None

    resolved = _safe_repo_path(root, relative_path)
    if resolved is None:
        warnings.append(f"{field}: path escapes repo root")
        return None

    if not resolved.exists() or not resolved.is_file():
        warnings.append(f"{field}: file not found: {relative_path}")
        return None

    ext = resolved.suffix.lower()
    mime = SAFE_IMAGE_EXTENSIONS.get(ext)
    if not mime:
        warnings.append(f"{field}: unsupported preview asset extension {ext}")
        return None

    data = base64.b64encode(resolved.read_bytes()).decode("ascii")
    return {
        "path": relative_path,
        "dataUrl": f"data:{mime};base64,{data}",
    }


def _find_app(project: dict[str, Any], app_name: str | None) -> dict[str, Any] | None:
    if not app_name:
        return None

    apps = project.get("apps")
    if not isinstance(apps, list):
        return None

    for app in apps:
        app_dict = _as_dict(app)
        if _as_string(app_dict.get("name")) == app_name:
            return app_dict

    return None


def _find_attached_keycloak_theme(app: dict[str, Any] | None) -> str | None:
    if not app:
        return None

    attached_services = app.get("attachedServices")
    if not isinstance(attached_services, list):
        return None

    for attached in attached_services:
        attached_dict = _as_dict(attached)
        if _as_string(attached_dict.get("service")) != "keycloak":
            continue

        params = _as_dict(attached_dict.get("params"))
        theme = _as_dict(params.get("theme"))
        return _as_string(theme.get("login"))

    return None


def _hex_or_fallback(value: str | None, fallback: str, field: str, warnings: list[str]) -> str:
    candidate = value or fallback
    if len(candidate) == 7 and candidate.startswith("#"):
        digits = candidate[1:]
        if all(char in "0123456789abcdefABCDEF" for char in digits):
            return candidate

    warnings.append(f"{field} is invalid; preview used fallback")
    return fallback


def project_theme_preview_json(
    root: Path,
    project_name: str,
    *,
    app_name: str | None = None,
) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    data = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    project = _as_dict(data)

    services = _as_dict(project.get("services"))
    keycloak = _as_dict(services.get("keycloak"))
    theme = _as_dict(keycloak.get("theme"))
    palette = _as_dict(theme.get("palette"))
    assets = _as_dict(theme.get("assets"))
    source = _as_dict(theme.get("source"))

    warnings: list[str] = []
    project_value = _as_string(project.get("name")) or project_name
    realm_login_theme = _as_string(theme.get("login"))

    app = _find_app(project, app_name)
    if app_name and app is None:
        warnings.append(f"app not found in project contract: {app_name}")

    client_login_theme = _find_attached_keycloak_theme(app)
    primary = _hex_or_fallback(
        _as_string(palette.get("primary")),
        "#1f2937",
        "services.keycloak.theme.palette.primary",
        warnings,
    )
    accent = _hex_or_fallback(
        _as_string(palette.get("accent")),
        "#2563eb",
        "services.keycloak.theme.palette.accent",
        warnings,
    )

    logo_path = _as_string(assets.get("logo"))
    favicon_path = _as_string(assets.get("favicon"))
    theme_name = client_login_theme or realm_login_theme or f"{project_value}-theme"

    return {
        "project": project_value,
        "appName": app_name,
        "themeName": theme_name,
        "realmTheme": {
            "login": realm_login_theme,
            "account": _as_string(theme.get("account")),
            "email": _as_string(theme.get("email")),
        },
        "clientTheme": {
            "login": client_login_theme,
        },
        "palette": {
            "primary": primary,
            "accent": accent,
        },
        "assets": {
            "logo": _read_asset_data_url(root, logo_path, "services.keycloak.theme.assets.logo", warnings),
            "favicon": _read_asset_data_url(root, favicon_path, "services.keycloak.theme.assets.favicon", warnings),
        },
        "source": {
            "type": _as_string(source.get("type")),
            "path": _as_string(source.get("path")),
        },
        "warnings": warnings,
    }
