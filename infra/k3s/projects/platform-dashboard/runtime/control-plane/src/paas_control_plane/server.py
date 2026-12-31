from __future__ import annotations

import json
import os
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Mapping
from urllib.parse import parse_qs, unquote, urlparse

from . import file_buckets
from . import app_secrets, app_settings, audit_log, auth, project_access
from .app_connections import app_connections_json
from .app_build import app_build_status_json
from .app_contract import app_contract_result_dict, build_app_contract_dict, create_app_contract
from . import app_hooks
from .app_revisions import list_revisions_json
from .app_readonly import app_diff_json, app_doctor_json, app_events_json, app_health_json, app_info_json, app_metrics_json, app_status_json, list_apps_json
from .app_logs import app_logs_follow_process, app_logs_json
from .contract_registry import seed_example_contracts
from .app_manifests import app_manifests_json
from .app_charts import app_charts_json
from .app_metrics_series import app_metrics_series_json
from .project_contract import add_app_ref_to_project_contract, find_project_contract, project_app_ref_result_dict
from .project_create import create_project_json
from .project_readonly import list_projects_json, project_diff_json, project_doctor_json, project_events_json, project_info_json, project_status_json
from .project_services import service_info_json
from .project_topology import project_topology_json
from .project_theme_preview import project_theme_preview_json
from .platform_readonly import platform_module_json
from .operation_store import OperationNotFound, create_operation_json, get_operation_json, list_operations_json, operation_target_name, reconcile_operations_json, run_operation_json
from .contract_validation import (
    validate_contract_file,
    validate_contract_yaml,
    validation_result_dict,
)


ROOT_DIR = Path(__file__).resolve().parents[3]


def json_bytes(payload: dict[str, Any]) -> bytes:
    return json.dumps(payload, indent=2, sort_keys=True).encode("utf-8")


class ControlPlaneHandler(BaseHTTPRequestHandler):
    server_version = "paas-control-plane/0.1"
    # Set by configure_auth(). Without a key, every request except /health is refused.
    auth_key: bytes | None = None
    auth_disabled = False
    identity: dict[str, Any] | None = None
    _audited = False
    _project: str | None = None  # the one that the request is about
    _refused = False
    _roles: dict[str, str] | None = None
    _body: dict[str, Any] | None = None  # one handler instance serves one HTTP/1.0 request

    def do_GET(self) -> None:
        path = urlparse(self.path).path

        if path == "/health":
            self.write_json(200, {"status": "ok", "service": "paas-control-plane"})
            return

        # Read by Prometheus, which has no account. Only numbers go here.
        if path == "/metrics":
            free = file_buckets.free_count(ROOT_DIR)
            text = "" if free is None else f"# TYPE paas_free_buckets gauge\npaas_free_buckets {free}\n"
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; version=0.0.4")
            self.send_header("Content-Length", str(len(text)))
            self.end_headers()
            self.wfile.write(text.encode())
            return

        if self.authorize_read(path):
            self.answer_read(path)

    def answer_read(self, path: str) -> None:
        if path == "/v1/access":
            self.handle_access()
            return

        members_match = self.match_project_members_path(path)
        if members_match:
            self.write_json(200, {"success": True, "members": project_access.members(ROOT_DIR, members_match[0])})
            return

        if path == "/v1/operations":
            self.handle_list_operations()
            return

        if path == "/v1/audit":
            self.handle_audit()
            return

        operation_match = self.match_operation_path(path)
        if operation_match:
            self.handle_get_operation(operation_match)
            return

        platform_match = self.match_platform_readonly_path(path)
        if platform_match:
            self.handle_platform_readonly(platform_match)
            return

        app_match = self.match_app_readonly_path(path)
        if app_match:
            app_name, view = app_match
            self.handle_app_readonly(app_name, view)
            return

        service_match = self.match_project_service_path(path)
        if service_match:
            project_name, service_type, action = service_match
            if action == "info":
                self.handle_project_service_info(project_name, service_type)
                return

        project_match = self.match_project_readonly_path(path)
        if project_match:
            project_name, view = project_match
            self.handle_project_readonly(project_name, view)
            return

        self.write_json(404, {"success": False, "error": "not found"})

    def do_POST(self) -> None:
        try:
            self.handle_post()
        finally:
            self.record_audit(500)  # only when nothing was answered

    def send_response(self, code: int, message: str | None = None) -> None:
        # Before the answer: a change that is announced always has its trace.
        if self.command == "POST":
            self.record_audit(int(code))
        super().send_response(code, message)

    def record_audit(self, status: int) -> None:
        """Keep who tried to change what. The calls of a CI are kept as operations."""
        path = urlparse(self.path).path
        if self._audited or self.identity is None or path == "/v1/contracts/validate" or self.match_project_theme_preview_path(path):
            return
        self._audited = True
        try:
            action, target = self.audited_action(path, self._body or {})
            audit_log.record(ROOT_DIR, {
                "actorId": self.identity["sub"], "actorName": self.identity.get("name"), "roles": self.identity["roles"],
                "action": action, "target": target, "project": self._project, "status": status,
                "outcome": "refused" if status == 403 or self._refused else "accepted" if 200 <= status < 300 else "failed",
            })
        except Exception as exc:
            # The change is already answered: say loudly that its trace is missing.
            self.log_message("ERROR audit not recorded path=%r error=%r", path, str(exc))

    def audited_action(self, path: str, body: dict[str, Any]) -> tuple[str, str | None]:
        _, app_name, project_name = self.mutation_scope(path, body)
        target = app_name or project_name
        if path == "/v1/operations":
            return str(body.get("type"))[:80], target
        if path == "/v1/projects":
            return "project.create", target
        if path == "/v1/apps/contract":
            return "app.contract", target
        if path == "/v1/platform/actions/restart":
            return "platform.restart", None
        if self.match_app_settings_path(path):
            return "app.settings", target
        secret = self.match_app_secret_path(path)
        if secret:
            return "app.secret.remove" if secret[1] else "app.secret.set", target
        member = self.match_project_members_path(path)
        if member:
            return "project.member.remove" if member[1] else "project.member.set", target
        hook = self.match_app_hook_path(path)
        if hook:
            return "app.hook.remove" if hook[1] else "app.hook.create", target
        for prefix, match in (("app", self.match_app_operation_path(path)), ("project", self.match_project_operation_path(path))):
            if match:
                return f"{prefix}.{match[1]}", target
        service = self.match_project_service_path(path)
        if service:
            return f"project.service.{'remove' if service[2] == 'info' else service[2]}", target
        if self.match_project_apps_path(path):
            return "project.app.addRef", target
        return path[:200], target

    def handle_audit(self) -> None:
        try:
            limit = int(parse_qs(urlparse(self.path).query).get("limit", ["50"])[0])
        except ValueError:
            self.write_json(400, {"success": False, "error": "limit must be an integer"})
            return
        entries = audit_log.recent(ROOT_DIR, max(1, min(limit, audit_log.MAX_LIMIT)), self.only_mine("audit:read", "at"))
        self.write_json(200, {"success": True, "entries": entries})

    def handle_post(self) -> None:
        path = urlparse(self.path).path

        # Called by GitHub or a CI: the signature of the body replaces the token of a person.
        called_app = self.match_hook_call_path(path)
        if called_app is not None:
            self.handle_hook_call(called_app)
            return

        if self.authorize_mutation(path):
            self.answer_post(path)

    def answer_post(self, path: str) -> None:
        if path == "/v1/operations/reconcile":
            self.handle_reconcile_operations()
            return

        operation_run_match = self.match_operation_run_path(path)
        if operation_run_match:
            self.handle_run_operation(operation_run_match)
            return

        if path == "/v1/operations":
            self.handle_create_operation()
            return

        if path == "/v1/contracts/validate":
            self.handle_validate_contract()
            return

        if path == "/v1/apps/contract":
            self.handle_create_app_contract()
            return

        if path == "/v1/platform/actions/restart":
            self.handle_platform_restart()
            return

        if path == "/v1/projects":
            self.handle_create_project()
            return

        members_match = self.match_project_members_path(path)
        if members_match:
            self.handle_change_members(*members_match)
            return

        settings_match = self.match_app_settings_path(path)
        if settings_match:
            self.handle_app_settings(settings_match)
            return

        secret_match = self.match_app_secret_path(path)
        if secret_match:
            self.handle_app_secret(*secret_match)
            return

        hook_match = self.match_app_hook_path(path)
        if hook_match:
            self.handle_app_hook(*hook_match)
            return

        app_operation_match = self.match_app_operation_path(path)
        if app_operation_match:
            app_name, operation = app_operation_match
            self.handle_app_operation(app_name, operation)
            return

        project_operation_match = self.match_project_operation_path(path)
        if project_operation_match:
            project_name, operation = project_operation_match
            self.handle_project_operation(project_name, operation)
            return

        theme_preview_match = self.match_project_theme_preview_path(path)
        if theme_preview_match:
            self.handle_project_theme_preview(theme_preview_match)
            return

        service_match = self.match_project_service_path(path)
        if service_match:
            project_name, service_type, action = service_match
            # GET /services/{serviceType} is service info.
            # POST /services/{serviceType} is service removal.
            if action == "info" and service_type:
                action = "remove"
            self.handle_project_service_action(project_name, service_type, action)
            return

        project_app_match = self.match_project_apps_path(path)
        if project_app_match:
            self.handle_add_project_app_ref(project_app_match)
            return

        self.write_json(404, {"success": False, "error": "not found"})

    def authenticate(self) -> bool:
        if self.auth_disabled:
            self.identity = {"sub": "anonymous", "name": None, "roles": [auth.ADMIN_ROLE]}
            return True
        try:
            if self.auth_key is None:
                raise auth.AuthError("authentication is not configured")
            self.identity = auth.verify_token(self.auth_key, self.headers.get("authorization"))
        except auth.AuthError as exc:
            self.write_json(401, {"success": False, "error": str(exc)})
            return False
        if self.identity["roles"]:
            project_access.remember(ROOT_DIR, self.identity)
        return True

    def my_projects(self, permission: str) -> set[str]:
        """The projects where the person has this permission as a member."""
        if self._roles is None:
            self._roles = project_access.roles_of(ROOT_DIR, self.identity["sub"]) if self.identity["roles"] else {}
        return {name for name, role in self._roles.items() if permission in auth.PROJECT_ROLE_PERMISSIONS[role]}

    def only_mine(self, permission: str, date: str) -> Callable[[dict[str, Any]], bool] | None:
        """Filter for what happened in the projects of the person. None: everything is visible."""
        if auth.has_permission(self.identity, permission):
            return None
        projects, created = self.my_projects(permission), project_access.since(ROOT_DIR)
        me = self.identity["sub"]

        def visible(item: dict[str, Any]) -> bool:
            # A project has no member before its creation ends, nor after its deletion.
            if item.get("type") in ("project.create", "project.delete") and item.get("actor") == me:
                return True
            return item.get("project") in projects and str(item.get(date)) >= created.get(item["project"], "")
        return visible

    def authorize(self, permission: str, app_name: str | None = None, project_name: str | None = None) -> bool:
        """The permission comes from the account, or from the project that the request is about."""
        if auth.has_permission(self.identity, permission):
            return True
        project = project_name or (project_access.project_of_app(ROOT_DIR, app_name) if app_name else None)
        reads = auth.has_permission(self.identity, "projects:read") or project in self.my_projects("projects:read")
        if (app_name or project_name) and not reads:
            return self.hide()
        if project is None or project not in self.my_projects(permission):
            return self.forbid(permission)
        return True

    def hide(self) -> bool:
        """The person must not learn that this exists."""
        self.log_message("hidden actor=%r path=%r", self.identity["sub"], self.path)
        self._refused = True
        self.write_json(404, {"success": False, "error": "not found"})
        return False

    def forbid(self, reason: str) -> bool:
        self.log_message("forbidden actor=%r path=%r reason=%r", self.identity["sub"], self.path, reason)
        self.write_json(403, {"success": False, "error": "forbidden", "required": reason})
        return False

    def authorize_read(self, path: str) -> bool:
        if not self.authenticate():
            return False
        app_match, project_match = self.match_app_readonly_path(path), self.match_project_readonly_path(path)
        # Their answer only holds what the person may see.
        if path in ("/v1/operations", "/v1/access") or self.match_operation_path(path) \
                or "list" in ((app_match or project_match or ("", ""))[1],):
            return bool(self.identity["roles"]) or self.forbid("a role")
        if path == "/v1/audit":
            return bool(self.my_projects("audit:read")) or self.authorize("audit:read")
        if self.match_platform_readonly_path(path):
            return self.authorize("platform:read")
        if app_match:
            diagnosis = app_match[1] in {"events", "doctor", "diff", "logs", "build"}
            return self.authorize("apps:diagnose" if diagnosis else "apps:read", app_name=app_match[0])
        if project_match:
            diagnosis = project_match[1] in {"doctor", "diff"}
            return self.authorize("apps:diagnose" if diagnosis else "projects:read", project_name=project_match[0])
        service_match, members_match = self.match_project_service_path(path), self.match_project_members_path(path)
        if service_match and service_match[2] == "info":
            return self.authorize("projects:read", project_name=service_match[0])
        if members_match and not members_match[1]:
            return self.authorize("projects:read", project_name=members_match[0])
        self.write_json(404, {"success": False, "error": "not found"})
        return False

    def authorize_mutation(self, path: str) -> bool:
        if not self.authenticate():
            return False
        try:
            body = self.read_json()
        except ValueError:
            self.write_json(400, {"success": False, "error": "invalid JSON body"})
            return False

        if path == "/v1/operations/reconcile" or self.match_operation_run_path(path):
            return auth.is_admin(self.identity) or self.forbid(auth.ADMIN_ROLE)

        permission, app_name, project_name = self.mutation_scope(path, body)
        if permission is None and path == "/v1/operations":
            self.write_json(400, {"success": False, "error": "a supported operation type is required"})
            return False
        if permission is None:
            self.write_json(404, {"success": False, "error": "not found"})
            return False
        params = body.get("params") if isinstance(body.get("params"), dict) else {}
        if path == "/v1/contracts/validate":
            allowed = bool(self.identity["roles"]) or self.forbid("a role")
        elif permission == "projects:create":
            allowed = self.authorize(permission) and self.new_project_is_free(project_name)
        elif path == "/v1/apps/contract":
            self._project = self.project_of_new_app(body)
            allowed = self.authorize(permission, project_name=self._project)
        else:
            self._project = project_name or (project_access.project_of_app(ROOT_DIR, app_name) if app_name else None)
            allowed = self.authorize(permission, app_name=app_name, project_name=self._project)
            if allowed and (self.match_project_apps_path(path) or body.get("type") == "project.app.addRef"):
                allowed = self.may_reference(body.get("appRef") or params.get("appRef"))
        if not allowed:
            return False

        overrides_path = any(
            isinstance(source, dict) and source.get(key)
            for source in (body, params) for key in ("outputPath", "projectPath")) \
            or (path == "/v1/contracts/validate" and body.get("path"))
        if overrides_path or app_name in auth.PLATFORM_APPS or project_name in auth.PLATFORM_PROJECTS:
            return auth.is_admin(self.identity) or self.forbid(auth.ADMIN_ROLE)
        return True

    def new_project_is_free(self, name: str | None) -> bool:
        if auth.is_admin(self.identity) or not name or not project_access.namespace_used(ROOT_DIR, f"project-{name}"):
            return True
        self.write_json(409, {"success": False, "error": "this name is already used"})
        return False

    def project_of_new_app(self, body: dict[str, Any]) -> str | None:
        """The project of the namespace where the app would run, whatever else the request says."""
        try:
            namespace = build_app_contract_dict({**body, "_root": str(ROOT_DIR)})["namespace"]
        except (ValueError, FileNotFoundError):
            return None
        return project_access.projects_by_namespace(ROOT_DIR).get(namespace)

    def may_reference(self, ref: Any) -> bool:
        """A project only takes the apps of its own namespace."""
        if ref is None or auth.is_admin(self.identity):
            return True
        name = Path(ref).name if isinstance(ref, str) else ""
        if name.endswith(".app.yaml") and ".." not in Path(ref).parts \
                and project_access.project_of_app(ROOT_DIR, name.removesuffix(".app.yaml")) == self._project:
            return True
        return self.hide()

    def mutation_scope(self, path: str, body: dict[str, Any]) -> tuple[str | None, str | None, str | None]:
        """Permission, app name and project name for a POST route."""
        name = body.get("name") if isinstance(body.get("name"), str) else None
        if path == "/v1/operations":
            operation_type = body.get("type")
            permission = auth.OPERATION_PERMISSIONS.get(operation_type) if isinstance(operation_type, str) else None
            target = body.get("target") if isinstance(body.get("target"), dict) else {}
            params = body.get("params") if isinstance(body.get("params"), dict) else {}
            try:
                target_name = operation_target_name(target, params)
            except ValueError:
                target_name = None
            if str(operation_type).startswith("platform."):
                return permission, None, None
            is_project = str(operation_type).startswith("project.")
            return permission, None if is_project else target_name, target_name if is_project else None
        if path == "/v1/contracts/validate":
            return "apps:diagnose", None, None
        if path == "/v1/apps/contract":
            return "apps:create", name.strip() if name else None, None
        if path == "/v1/platform/actions/restart":
            return "platform:restart", None, None
        if path == "/v1/projects":
            return "projects:create", None, name.strip() if name else None

        settings_match = self.match_app_settings_path(path)
        if settings_match:
            return "apps:deploy", settings_match, None
        hook_match = self.match_app_secret_path(path) or self.match_app_hook_path(path)
        if hook_match:
            return "apps:deploy", hook_match[0], None
        app_match = self.match_app_operation_path(path)
        if app_match:
            return auth.OPERATION_PERMISSIONS[f"app.{app_match[1]}"], app_match[0], None
        project_match = self.match_project_operation_path(path)
        if project_match:
            return auth.OPERATION_PERMISSIONS[f"project.{project_match[1]}"], None, project_match[0]
        theme_match = self.match_project_theme_preview_path(path)
        if theme_match:
            return "projects:read", None, theme_match
        members_match = self.match_project_members_path(path)
        if members_match:
            return "members:manage", None, members_match[0]
        service_match = self.match_project_service_path(path)
        if service_match:
            return "services:manage", None, service_match[0]
        apps_match = self.match_project_apps_path(path)
        if apps_match:
            return "apps:create", None, unquote(apps_match)
        return None, None, None

    def create_operation(self, body: dict[str, Any]) -> dict[str, Any]:
        name = body.get("target", {}).get("name") if isinstance(body.get("target"), dict) else None
        if body.get("type") in ("app.build", "app.deploy") and auth.is_admin(self.identity) and isinstance(name, str):
            project_access.approve_build(ROOT_DIR, name)
        operation = create_operation_json(ROOT_DIR, body, actor={**self.identity, "project": self._project})
        self.log_message(
            "operation accepted id=%s type=%r actor=%r",
            operation["operationId"], operation["type"], self.identity["sub"])
        return operation

    def match_operation_path(self, path: str) -> str | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 3 and parts[0] == "v1" and parts[1] == "operations":
            return unquote(parts[2])
        return None

    def match_operation_run_path(self, path: str) -> str | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 4 and parts[0] == "v1" and parts[1] == "operations" and parts[3] == "run":
            return unquote(parts[2])
        return None

    def wants_operation_response(self, body: dict[str, Any]) -> bool:
        query = parse_qs(urlparse(self.path).query)
        return (
            query.get("mode", [""])[0] == "operation"
            or query.get("asOperation", ["false"])[0] == "true"
            or body.get("asOperation") is True
        )

    def operation_execution_fields(self, body: dict[str, Any]) -> dict[str, Any]:
        # Mutating control-plane HTTP endpoints are async-only.
        # Only the operations worker should execute queued operations.
        return {"execution": "async", "async": True}

    def operation_params(self, body: dict[str, Any]) -> dict[str, Any]:
        params = dict(body)
        params.pop("asOperation", None)
        params.pop("execution", None)
        params.pop("async", None)
        return params

    def match_platform_readonly_path(self, path: str) -> str | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 3 and parts[0] == "v1" and parts[1] == "platform" and parts[2] in {"database", "cache", "auth", "messaging", "edge", "observability", "backups"}:
            return parts[2]
        return None

    def match_app_readonly_path(self, path: str) -> tuple[str | None, str] | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 2 and parts[0] == "v1" and parts[1] == "apps":
            return None, "list"
        if len(parts) == 3 and parts[0] == "v1" and parts[1] == "apps":
            return unquote(parts[2]), "info"
        if len(parts) == 4 and parts[0] == "v1" and parts[1] == "apps" and parts[3] in {"status", "health", "events", "doctor", "diff", "metrics", "metrics-series", "charts", "logs", "manifests", "build", "revisions", "hook", "connections"}:
            return unquote(parts[2]), parts[3]
        return None

    def match_hook_call_path(self, path: str) -> str | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 4 and parts[:3] == ["v1", "hooks", "apps"]:
            return unquote(parts[3])
        return None

    def match_app_hook_path(self, path: str) -> tuple[str, bool] | None:
        """App name, and whether its deployment address is removed."""
        parts = [part for part in path.split("/") if part]
        if parts[:2] == ["v1", "apps"] and parts[3:] in (["hook"], ["hook", "delete"]):
            return unquote(parts[2]), len(parts) == 5
        return None

    def match_app_settings_path(self, path: str) -> str | None:
        parts = [part for part in path.split("/") if part]
        return unquote(parts[2]) if parts[:2] == ["v1", "apps"] and parts[3:] == ["settings"] else None

    def match_app_secret_path(self, path: str) -> tuple[str, bool] | None:
        """App name, and whether the secret is removed."""
        parts = [part for part in path.split("/") if part]
        if parts[:2] == ["v1", "apps"] and parts[3:] in (["secrets"], ["secrets", "delete"]):
            return unquote(parts[2]), len(parts) == 5
        return None

    def match_app_operation_path(self, path: str) -> tuple[str, str] | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 4 and parts[0] == "v1" and parts[1] == "apps" and parts[3] in {"build", "deploy", "rollback", "restart", "refresh", "delete"}:
            return unquote(parts[2]), parts[3]
        return None

    def match_project_operation_path(self, path: str) -> tuple[str, str] | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 4 and parts[0] == "v1" and parts[1] == "projects" and parts[3] in {"deploy", "delete"}:
            return unquote(parts[2]), parts[3]
        return None

    def match_project_readonly_path(self, path: str) -> tuple[str | None, str] | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 2 and parts[0] == "v1" and parts[1] == "projects":
            return None, "list"
        if len(parts) == 3 and parts[0] == "v1" and parts[1] == "projects":
            return unquote(parts[2]), "info"
        if len(parts) == 4 and parts[0] == "v1" and parts[1] == "projects" and parts[3] in {"status", "events", "doctor", "diff", "topology"}:
            return unquote(parts[2]), parts[3]
        return None

    def match_project_theme_preview_path(self, path: str) -> str | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 5 and parts[0] == "v1" and parts[1] == "projects" and parts[3] == "themes" and parts[4] == "preview":
            return unquote(parts[2])
        return None

    def match_project_members_path(self, path: str) -> tuple[str, bool] | None:
        """Project, and whether the request removes a member."""
        parts = [part for part in path.split("/") if part]
        if parts[:2] == ["v1", "projects"] and parts[3:] in (["members"], ["members", "delete"]):
            return unquote(parts[2]), len(parts) == 5
        return None

    def match_project_service_path(self, path: str) -> tuple[str, str | None, str] | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 4 and parts[0] == "v1" and parts[1] == "projects" and parts[3] == "services":
            return unquote(parts[2]), None, "add"
        if len(parts) == 5 and parts[0] == "v1" and parts[1] == "projects" and parts[3] == "services":
            return unquote(parts[2]), unquote(parts[4]), "info"
        if len(parts) == 6 and parts[0] == "v1" and parts[1] == "projects" and parts[3] == "services" and parts[5] in {"attach", "detach"}:
            return unquote(parts[2]), unquote(parts[4]), parts[5]
        return None

    def match_project_apps_path(self, path: str) -> str | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 4 and parts[0] == "v1" and parts[1] == "projects" and parts[3] == "apps":
            return parts[2]
        return None

    def handle_list_operations(self) -> None:
        try:
            query = parse_qs(urlparse(self.path).query)
            raw_limit = query.get("limit", ["50"])[0]
            raw_status = query.get("status", [None])[0]
            try:
                limit = int(raw_limit)
            except ValueError:
                self.write_json(400, {"success": False, "error": "limit must be an integer"})
                return
            status = raw_status if raw_status in {"accepted", "running", "succeeded", "failed"} else None
            self.write_json(200, list_operations_json(
                ROOT_DIR, limit=limit, status=status, visible=self.only_mine("operations:read", "createdAt")))
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_create_operation(self) -> None:
        try:
            body = self.read_json()
            self.write_json(202, self.create_operation(body))
        except ValueError as exc:
            self.write_json(400, {"success": False, "error": str(exc)})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_run_operation(self, operation_id: str) -> None:
        try:
            self.write_json(200, run_operation_json(ROOT_DIR, operation_id))
        except OperationNotFound:
            self.write_json(404, {"success": False, "error": "operation not found"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_reconcile_operations(self) -> None:
        try:
            body = self.read_json()
            raw_limit = body.get("limit", 10) if isinstance(body, dict) else 10
            try:
                limit = int(raw_limit)
            except (TypeError, ValueError):
                self.write_json(400, {"success": False, "error": "limit must be an integer"})
                return
            self.write_json(200, reconcile_operations_json(ROOT_DIR, limit=limit))
        except ValueError as exc:
            self.write_json(400, {"success": False, "error": str(exc)})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_get_operation(self, operation_id: str) -> None:
        try:
            operation, visible = get_operation_json(ROOT_DIR, operation_id), self.only_mine("operations:read", "createdAt")
            if visible is not None and not visible(operation):
                raise OperationNotFound(operation_id)
            self.write_json(200, operation)
        except OperationNotFound:
            self.write_json(404, {"success": False, "error": "operation not found"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_create_project(self) -> None:
        try:
            body = self.read_json()
            name = body.get("name")
            profile = body.get("profile")
            if not isinstance(name, str) or not name:
                self.write_json(400, {"success": False, "error": "name is required"})
                return
            if profile is not None and not isinstance(profile, str):
                self.write_json(400, {"success": False, "error": "profile must be a string"})
                return
            self.write_json(
                202,
                self.create_operation(
                    {
                        "type": "project.create",
                        "target": {"name": name},
                        "params": {"profile": profile} if isinstance(profile, str) else {},
                        **self.operation_execution_fields(body),
                    },
                ),
            )
        except FileExistsError as exc:
            self.write_json(409, {"success": False, "error": str(exc)})
        except ValueError as exc:
            self.write_json(400, {"success": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_platform_restart(self) -> None:
        try:
            body = self.read_json()
            name = body.get("name")
            namespace = body.get("namespace")
            if not isinstance(name, str) or not name:
                self.write_json(400, {"success": False, "error": "missing name"})
                return
            dry_run = body.get("dryRun") is True
            self.write_json(
                202,
                self.create_operation(
                    {
                        "type": "platform.restart",
                        "target": {"name": name, "namespace": namespace},
                        "params": {"dryRun": dry_run},
                        **self.operation_execution_fields(body),
                    },
                ),
            )
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": "restart failed", "detail": str(exc)})

    def handle_platform_readonly(self, module: str) -> None:
        try:
            self.write_json(200, platform_module_json(ROOT_DIR, module))
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_app_readonly(self, app_name: str | None, view: str) -> None:
        try:
            if view == "list":
                everything = auth.has_permission(self.identity, "apps:read")
                self.write_json(200, list_apps_json(
                    ROOT_DIR, None if everything else project_access.apps_of(ROOT_DIR, self.my_projects("apps:read"))))
                return
            if not app_name:
                self.write_json(400, {"success": False, "error": "app name is required"})
                return
            if view == "info":
                self.write_json(200, app_info_json(ROOT_DIR, app_name))
                return
            if view == "status":
                self.write_json(200, app_status_json(ROOT_DIR, app_name))
                return
            if view == "health":
                self.write_json(200, app_health_json(ROOT_DIR, app_name))
                return
            if view == "events":
                self.write_json(200, app_events_json(ROOT_DIR, app_name))
                return
            if view == "connections":
                self.write_json(200, app_connections_json(ROOT_DIR, app_name))
                return
            if view == "doctor":
                self.write_json(200, app_doctor_json(ROOT_DIR, app_name))
                return
            if view == "diff":
                self.write_json(200, app_diff_json(ROOT_DIR, app_name))
                return
            if view == "metrics":
                self.write_json(200, app_metrics_json(ROOT_DIR, app_name))
                return
            if view == "charts":
                range_name = parse_qs(urlparse(self.path).query).get("range", ["1h"])[0]
                self.write_json(200, app_charts_json(ROOT_DIR, app_name, range_name=range_name))
                return
            if view == "metrics-series":
                query = parse_qs(urlparse(self.path).query)
                range_name = query.get("range", ["1h"])[0]
                metrics = ",".join(query.get("metrics", ["cpu,memory"])).split(",")
                self.write_json(
                    200,
                    app_metrics_series_json(
                        ROOT_DIR,
                        app_name,
                        range_name=range_name,
                        metrics=metrics,
                    ),
                )
                return
            if view == "logs":
                query = parse_qs(urlparse(self.path).query)
                previous = query.get("previous", ["false"])[0] == "true"
                follow = query.get("follow", ["false"])[0] == "true"
                if follow:
                    self.write_logs_follow_stream(app_name, previous=previous)
                    return
                self.write_json(200, app_logs_json(ROOT_DIR, app_name, previous=previous))
                return
            if view == "manifests":
                self.write_json(200, app_manifests_json(ROOT_DIR, app_name))
                return
            if view == "revisions":
                self.write_json(200, list_revisions_json(ROOT_DIR, app_name))
                return
            if view == "hook":
                self.write_json(200, app_hooks.hook_status_json(ROOT_DIR, app_name))
                return
            if view == "build":
                self.write_json(200, app_build_status_json(ROOT_DIR, app_name))
                return
            self.write_json(404, {"success": False, "error": "not found"})
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_access(self) -> None:
        """What the person may do: everywhere, or with one app or project."""
        query = parse_qs(urlparse(self.path).query)
        app_name, project = query.get("app", [None])[0], query.get("project", [None])[0]
        everywhere = {p for role in self.identity["roles"] for p in auth.ROLE_PERMISSIONS[role]}
        if app_name is None and project is None:
            if self.my_projects("audit:read"):
                everywhere.add("audit:read")
            self.write_json(200, {"success": True, "project": None, "role": None, "permissions": sorted(everywhere)})
            return
        if app_name is not None:
            project = project_access.project_of_app(ROOT_DIR, app_name)
        self.my_projects("projects:read")
        role = (self._roles or {}).get(project or "")
        seen = role or "projects:read" in everywhere
        permissions = everywhere | auth.PROJECT_ROLE_PERMISSIONS.get(role or "", set()) if seen else set()
        self.write_json(200, {"success": True, "project": project if seen else None, "role": role,
                              "permissions": sorted(permissions)})

    def handle_change_members(self, project_name: str, remove: bool) -> None:
        try:
            body = self.read_json()
            find_project_contract(ROOT_DIR, project_name)
            if project_name in auth.PLATFORM_PROJECTS:
                raise project_access.AccessError(403, "the projects of the platform have no member")
            if remove:
                project_access.remove_member(ROOT_DIR, project_name, body.get("id"))
            else:
                project_access.add_member(ROOT_DIR, project_name, body.get("login"), body.get("role"))
            self.write_json(200, {"success": True, "members": project_access.members(ROOT_DIR, project_name)})
        except project_access.AccessError as exc:
            self.write_json(exc.status, {"success": False, "error": str(exc)})
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_app_settings(self, app_name: str) -> None:
        try:
            self.write_json(200, {"success": True, **app_settings.change_settings(ROOT_DIR, app_name, self.read_json())})
        except app_settings.SettingsError as exc:
            self.write_json(400, {"success": False, "code": exc.code, "error": str(exc)})
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except Exception as exc:
            self.log_message("settings not saved app=%r error=%r", app_name, type(exc).__name__)
            self.write_json(500, {"success": False, "error": "the settings could not be saved"})

    def handle_app_secret(self, app_name: str, remove: bool) -> None:
        try:
            body = self.read_json()
            if remove:
                result = app_secrets.remove_secret(ROOT_DIR, app_name, body.get("variable"))
            else:
                result = app_secrets.set_secret(ROOT_DIR, app_name, body.get("variable"), body.get("value"))
            self.write_json(200, {"success": True, **result})
        except app_secrets.SecretError as exc:
            self.write_json(exc.status, {"success": False, "error": str(exc)})
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except Exception as exc:
            # The text of an unexpected error may quote the request.
            self.log_message("secret not saved app=%r error=%r", app_name, type(exc).__name__)
            self.write_json(500, {"success": False, "error": "the secret could not be saved"})

    def handle_app_hook(self, app_name: str, remove: bool) -> None:
        try:
            if remove:
                app_hooks.delete_hook(ROOT_DIR, app_name)
                self.write_json(200, {"success": True, **app_hooks.hook_status_json(ROOT_DIR, app_name)})
            elif self.auth_key is None:
                self.write_json(503, {"success": False, "error": "authentication is not configured"})
            else:
                actor = self.identity.get("name") or self.identity["sub"]
                self.write_json(201, {"success": True, **app_hooks.create_hook(ROOT_DIR, self.auth_key, app_name, actor)})
            self.log_message("deployment address app=%r removed=%s actor=%r", app_name, remove, self.identity["sub"])
        except app_hooks.HookError as exc:
            self.write_json(exc.status, {"success": False, "error": str(exc)})
        except (FileNotFoundError, ValueError) as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_hook_call(self, app_name: str) -> None:
        try:
            size = self.headers.get("content-length") or "0"
            if not size.isdecimal() or int(size) > app_hooks.MAX_BODY:
                raise app_hooks.HookError(413, "the body is too large")
            if self.auth_key is None:
                raise app_hooks.HookError(503, "authentication is not configured")
            result = app_hooks.receive_call(ROOT_DIR, self.auth_key, app_name, self.headers, self.rfile.read(int(size)))
            self.log_message("deployment call app=%r result=%r", app_name, result)
            self.write_json(202 if result["accepted"] else 200, {"success": True, **result})
        except app_hooks.HookError as exc:
            self.log_message("deployment call refused app=%r reason=%r", app_name, str(exc))
            self.write_json(exc.status, {"success": False, "error": str(exc)})
        except Exception as exc:
            # Anyone can reach this route: the details stay in the log.
            self.log_message("deployment call failed app=%r error=%r", app_name, str(exc))
            self.write_json(500, {"success": False, "error": "the call could not be recorded"})

    def handle_app_operation(self, app_name: str, operation: str) -> None:
        try:
            body = self.read_json()
            if operation not in {"build", "deploy", "rollback", "restart", "refresh", "delete"}:
                self.write_json(404, {"success": False, "error": "not found"})
                return

            operation_type = f"app.{operation}"
            params = self.operation_params(body)
            if operation == "rollback" and (type(body.get("revision")) is not int or body["revision"] < 1):
                self.write_json(400, {"success": False, "error": "revision must be a positive integer"})
                return
            self.write_json(
                202,
                self.create_operation(
                    {
                        "type": operation_type,
                        "target": {"name": app_name},
                        "params": params,
                        **self.operation_execution_fields(body),
                    },
                ),
            )
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_project_operation(self, project_name: str, operation: str) -> None:
        try:
            body = self.read_json()
            if operation not in {"deploy", "delete"}:
                self.write_json(404, {"success": False, "error": "not found"})
                return

            operation_type = f"project.{operation}"
            params = self.operation_params(body)
            self.write_json(
                202,
                self.create_operation(
                    {
                        "type": operation_type,
                        "target": {"name": project_name},
                        "params": params,
                        **self.operation_execution_fields(body),
                    },
                ),
            )
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_project_readonly(self, project_name: str | None, view: str) -> None:
        try:
            if view == "list":
                payload = list_projects_json(ROOT_DIR)
                if not auth.has_permission(self.identity, "projects:read"):
                    mine = self.my_projects("projects:read")
                    payload = {"items": [item for item in payload["items"] if item["projectName"] in mine], "warnings": []}
                self.write_json(200, payload)
                return
            if not project_name:
                self.write_json(400, {"success": False, "error": "project name is required"})
                return
            if view == "info":
                self.write_json(200, project_info_json(ROOT_DIR, project_name))
                return
            if view == "status":
                self.write_json(200, project_status_json(ROOT_DIR, project_name))
                return
            if view == "events":
                self.write_json(200, project_events_json(ROOT_DIR, project_name))
                return
            if view == "doctor":
                self.write_json(200, project_doctor_json(ROOT_DIR, project_name))
                return
            if view == "diff":
                self.write_json(200, project_diff_json(ROOT_DIR, project_name))
                return
            if view == "topology":
                self.write_json(200, project_topology_json(ROOT_DIR, project_name))
                return
            self.write_json(404, {"success": False, "error": "not found"})
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_project_theme_preview(self, project_name: str) -> None:
        try:
            body = self.read_json()
            app_name = body.get("appName")
            self.write_json(
                200,
                project_theme_preview_json(
                    ROOT_DIR,
                    project_name,
                    app_name=app_name if isinstance(app_name, str) else None,
                ),
            )
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_project_service_info(self, project_name: str, service_type: str | None) -> None:
        try:
            if not service_type:
                self.write_json(400, {"success": False, "error": "service type is required"})
                return
            self.write_json(200, service_info_json(ROOT_DIR, project_name, service_type))
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_project_service_action(
        self,
        project_name: str,
        service_type: str | None,
        action: str,
    ) -> None:
        try:
            body = self.read_json()

            if action == "info":
                if not service_type:
                    self.write_json(400, {"success": False, "error": "service type is required"})
                    return
                self.write_json(200, service_info_json(ROOT_DIR, project_name, service_type))
                return

            if action == "add":
                candidate_service_type = body.get("serviceType")
                if not isinstance(candidate_service_type, str) or not candidate_service_type:
                    self.write_json(400, {"success": False, "error": "serviceType is required"})
                    return
                operation_type = "project.service.add"
                params = self.operation_params(body)
                params.setdefault("serviceType", candidate_service_type)
            elif action == "remove":
                if not service_type:
                    self.write_json(400, {"success": False, "error": "service type is required"})
                    return
                operation_type = "project.service.remove"
                params = self.operation_params(body)
                params.setdefault("serviceType", service_type)
            elif action == "attach":
                if not service_type:
                    self.write_json(400, {"success": False, "error": "service type is required"})
                    return
                app_name = body.get("appName")
                if not isinstance(app_name, str) or not app_name:
                    self.write_json(400, {"success": False, "error": "appName is required"})
                    return
                operation_type = "project.service.attach"
                params = self.operation_params(body)
                params.setdefault("serviceType", service_type)
            elif action == "detach":
                if not service_type:
                    self.write_json(400, {"success": False, "error": "service type is required"})
                    return
                app_name = body.get("appName")
                if not isinstance(app_name, str) or not app_name:
                    self.write_json(400, {"success": False, "error": "appName is required"})
                    return
                operation_type = "project.service.detach"
                params = self.operation_params(body)
                params.setdefault("serviceType", service_type)
            else:
                self.write_json(404, {"success": False, "error": "not found"})
                return

            self.write_json(
                202,
                self.create_operation(
                    {
                        "type": operation_type,
                        "target": {"name": project_name},
                        "params": params,
                        **self.operation_execution_fields(body),
                    },
                ),
            )
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_add_project_app_ref(self, project_name: str) -> None:
        try:
            body = self.read_json()
            if self.wants_operation_response(body):
                params = self.operation_params(body)
                self.write_json(
                    202,
                    self.create_operation(
                        {
                            "type": "project.app.addRef",
                            "target": {"name": project_name},
                            "params": params,
                            **self.operation_execution_fields(body),
                        },
                    ),
                )
                return

            body["projectName"] = project_name
            result = add_app_ref_to_project_contract(
                body,
                ROOT_DIR,
                write=bool(body.get("write", False)),
            )
            self.write_json(200 if result.success else 400, project_app_ref_result_dict(result))
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except Exception as exc:
            self.write_json(400, {"success": False, "error": str(exc)})

    def handle_create_app_contract(self) -> None:
        try:
            body = self.read_json()
            result = create_app_contract(
                body,
                ROOT_DIR,
                output_path=body.get("outputPath"),
                write=bool(body.get("write", False)),
            )
            self.write_json(200 if result.success else 400, app_contract_result_dict(result))
        except FileExistsError as exc:
            self.write_json(409, {"success": False, "error": str(exc)})
        except Exception as exc:
            self.write_json(400, {"success": False, "error": str(exc)})

    def handle_validate_contract(self) -> None:
        try:
            body = self.read_json()
            kind = body.get("kind")
            if kind not in ("app", "project"):
                self.write_json(400, {"success": False, "error": "kind must be app or project"})
                return

            if isinstance(body.get("yaml"), str):
                result = validate_contract_yaml(body["yaml"], kind, ROOT_DIR)
            elif isinstance(body.get("path"), str):
                result = validate_contract_file(body["path"], kind, ROOT_DIR)
            else:
                self.write_json(400, {"success": False, "error": "request must include yaml or path"})
                return

            self.write_json(200, validation_result_dict(result))
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def read_json(self) -> dict[str, Any]:
        # The body can only be read once from the socket: authorization reads it first.
        if self._body is None:
            self._body = self._read_body()
        return dict(self._body)

    def _read_body(self) -> dict[str, Any]:
        size = int(self.headers.get("content-length", "0") or "0")
        raw = self.rfile.read(size)
        if not raw:
            return {}
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("JSON body must be an object")
        return data

    def write_json(self, status: int, payload: dict[str, Any]) -> None:
        data = json_bytes(payload)
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def write_sse_event(self, event: str, payload: dict[str, Any]) -> None:
        data = f"event: {event}\ndata: {json.dumps(payload, sort_keys=True)}\n\n".encode("utf-8")
        self.wfile.write(data)
        self.wfile.flush()

    def write_logs_follow_stream(self, app_name: str, *, previous: bool = False) -> None:
        process: subprocess.Popen[str] | None = None
        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.send_header("cache-control", "no-cache, no-transform")
        self.send_header("connection", "keep-alive")
        self.end_headers()

        try:
            process = app_logs_follow_process(ROOT_DIR, app_name, previous=previous)
            self.write_sse_event("open", {"name": app_name, "previous": previous})

            if process.stdout is not None:
                for line in process.stdout:
                    clean = line.rstrip("\r\n")
                    if clean:
                        self.write_sse_event("line", {"line": clean})

            code = process.wait()
            if process.stderr is not None:
                err = process.stderr.read().strip()
                if err:
                    self.write_sse_event("error", {"message": err})
            self.write_sse_event("done", {"code": code})
        except (BrokenPipeError, ConnectionResetError):
            if process is not None:
                process.terminate()
        except Exception as exc:
            try:
                self.write_sse_event("error", {"message": str(exc)})
                self.write_sse_event("done", {"code": 1})
            except (BrokenPipeError, ConnectionResetError):
                pass
        finally:
            if process is not None and process.poll() is None:
                process.terminate()

    def log_message(self, fmt: str, *args: Any) -> None:
        import sys
        import datetime
        ts = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        print(f"{ts} {fmt % args}", file=sys.stderr, flush=True)


def configure_auth(host: str, env: Mapping[str, str]) -> bytes | None:
    """Return the signing key, or None when auth is explicitly disabled for local use."""
    if env.get("PAAS_CONTROL_PLANE_AUTH_MODE") == "disabled":
        if host not in {"127.0.0.1", "::1", "localhost"}:
            raise SystemExit("PAAS_CONTROL_PLANE_AUTH_MODE=disabled is only allowed on a loopback host")
        return None
    secret = env.get("NEXTAUTH_SECRET")
    if not secret:
        raise SystemExit("NEXTAUTH_SECRET is required to authenticate control-plane requests")
    return auth.derive_key(secret)


def run(host: str = "127.0.0.1", port: int = 8787) -> None:
    ControlPlaneHandler.auth_key = configure_auth(host, os.environ)
    ControlPlaneHandler.auth_disabled = ControlPlaneHandler.auth_key is None
    seed_result = seed_example_contracts(ROOT_DIR)
    print(f"contract registry bootstrap: {seed_result}", flush=True)
    server = ThreadingHTTPServer((host, port), ControlPlaneHandler)
    print(f"paas-control-plane listening on http://{host}:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    run()
