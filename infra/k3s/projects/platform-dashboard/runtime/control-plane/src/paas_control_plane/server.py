from __future__ import annotations

import json
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from .app_build import app_build_status_json
from .app_contract import app_contract_result_dict, create_app_contract
from .app_readonly import app_diff_json, app_doctor_json, app_events_json, app_health_json, app_info_json, app_metrics_json, app_status_json, list_apps_json
from .app_operations import build_app_json, delete_app_json, deploy_app_json, refresh_app_json, restart_app_json
from .app_logs import app_logs_follow_process, app_logs_json
from .app_manifests import app_manifests_json
from .app_metrics_series import app_metrics_series_json
from .project_contract import add_app_ref_to_project_contract, project_app_ref_result_dict
from .project_create import create_project_json
from .project_readonly import list_projects_json, project_diff_json, project_doctor_json, project_events_json, project_info_json, project_status_json
from .project_operations import delete_project_json, deploy_project_json
from .project_services import add_service_json, attach_service_json, detach_service_json, remove_service_json, service_info_json
from .project_topology import project_topology_json
from .project_theme_preview import project_theme_preview_json
from .platform_readonly import platform_module_json
from .platform_actions import platform_restart_json
from .operation_store import OperationNotFound, create_operation_json, get_operation_json, list_operations_json, reconcile_operations_json, run_operation_json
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

    def do_GET(self) -> None:
        path = urlparse(self.path).path

        if path == "/health":
            self.write_json(200, {"status": "ok", "service": "paas-control-plane"})
            return

        if path == "/v1/operations":
            self.handle_list_operations()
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

        self.write_json(404, {\"success\": False, \"error\": "not found"})

    def do_POST(self) -> None:
        path = urlparse(self.path).path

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
            self.handle_project_service_action(project_name, service_type, action)
            return

        project_app_match = self.match_project_apps_path(path)
        if project_app_match:
            self.handle_add_project_app_ref(project_app_match)
            return

        self.write_json(404, {\"success\": False, \"error\": "not found"})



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
        fields: dict[str, Any] = {}
        execution = body.get("execution")
        if execution in {"sync", "async"}:
            fields["execution"] = execution
        if body.get("async") is True:
            fields["async"] = True
        return fields

    def operation_params(self, body: dict[str, Any]) -> dict[str, Any]:
        params = dict(body)
        params.pop("asOperation", None)
        params.pop("execution", None)
        params.pop("async", None)
        return params

    def match_platform_readonly_path(self, path: str) -> str | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 3 and parts[0] == "v1" and parts[1] == "platform" and parts[2] in {"database", "cache", "storage", "edge", "observability"}:
            return parts[2]
        return None

    def match_app_readonly_path(self, path: str) -> tuple[str | None, str] | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 2 and parts[0] == "v1" and parts[1] == "apps":
            return None, "list"
        if len(parts) == 3 and parts[0] == "v1" and parts[1] == "apps":
            return unquote(parts[2]), "info"
        if len(parts) == 4 and parts[0] == "v1" and parts[1] == "apps" and parts[3] in {"status", "health", "events", "doctor", "diff", "metrics", "metrics-series", "logs", "manifests", "build"}:
            return unquote(parts[2]), parts[3]
        return None

    def match_app_operation_path(self, path: str) -> tuple[str, str] | None:
        parts = [part for part in path.split("/") if part]
        if len(parts) == 4 and parts[0] == "v1" and parts[1] == "apps" and parts[3] in {"build", "deploy", "restart", "refresh", "delete"}:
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
                self.write_json(400, {\"success\": False, \"error\": "limit must be an integer"})
                return
            status = raw_status if raw_status in {"accepted", "running", "succeeded", "failed"} else None
            self.write_json(200, list_operations_json(ROOT_DIR, limit=limit, status=status))
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_create_operation(self) -> None:
        try:
            body = self.read_json()
            self.write_json(202, create_operation_json(ROOT_DIR, body))
        except ValueError as exc:
            self.write_json(400, {\"success\": False, \"error\": str(exc)})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_run_operation(self, operation_id: str) -> None:
        try:
            self.write_json(200, run_operation_json(ROOT_DIR, operation_id))
        except OperationNotFound:
            self.write_json(404, {\"success\": False, \"error\": "operation not found"})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_reconcile_operations(self) -> None:
        try:
            body = self.read_json()
            raw_limit = body.get("limit", 10) if isinstance(body, dict) else 10
            try:
                limit = int(raw_limit)
            except (TypeError, ValueError):
                self.write_json(400, {\"success\": False, \"error\": "limit must be an integer"})
                return
            self.write_json(200, reconcile_operations_json(ROOT_DIR, limit=limit))
        except ValueError as exc:
            self.write_json(400, {\"success\": False, \"error\": str(exc)})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_get_operation(self, operation_id: str) -> None:
        try:
            self.write_json(200, get_operation_json(ROOT_DIR, operation_id))
        except OperationNotFound:
            self.write_json(404, {\"success\": False, \"error\": "operation not found"})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_create_project(self) -> None:
        try:
            body = self.read_json()
            name = body.get("name")
            profile = body.get("profile")
            if not isinstance(name, str) or not name:
                self.write_json(400, {\"success\": False, \"error\": "name is required"})
                return
            if profile is not None and not isinstance(profile, str):
                self.write_json(400, {\"success\": False, \"error\": "profile must be a string"})
                return
            if self.wants_operation_response(body):
                self.write_json(
                    202,
                    create_operation_json(
                        ROOT_DIR,
                        {
                            "type": "project.create",
                            "target": {"name": name},
                            "params": {"profile": profile} if isinstance(profile, str) else {},
                            **self.operation_execution_fields(body),
                        },
                    ),
                )
                return
            self.write_json(200, create_project_json(ROOT_DIR, name, profile))
        except FileExistsError as exc:
            self.write_json(409, {\"success\": False, \"error\": str(exc)})
        except ValueError as exc:
            self.write_json(400, {\"success\": False, \"error\": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {\"success\": False, \"error\": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_platform_restart(self) -> None:
        try:
            body = self.read_json()
            name = body.get("name")
            namespace = body.get("namespace")
            if not isinstance(name, str) or not name:
                self.write_json(400, {\"success\": False, \"error\": "missing name"})
                return
            dry_run = body.get("dryRun") is True
            if self.wants_operation_response(body):
                self.write_json(
                    202,
                    create_operation_json(
                        ROOT_DIR,
                        {
                            "type": "platform.restart",
                            "target": {"name": name, "namespace": namespace},
                            "params": {"dryRun": dry_run},
                            **self.operation_execution_fields(body),
                        },
                    ),
                )
                return
            self.write_json(200, platform_restart_json(ROOT_DIR, name, namespace=namespace, dry_run=dry_run))
        except subprocess.TimeoutExpired:
            self.write_json(504, {\"success\": False, \"error\": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": "restart failed", "detail": str(exc)})

    def handle_platform_readonly(self, module: str) -> None:
        try:
            self.write_json(200, platform_module_json(ROOT_DIR, module))
        except subprocess.TimeoutExpired:
            self.write_json(504, {\"success\": False, \"error\": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_app_readonly(self, app_name: str | None, view: str) -> None:
        try:
            if view == "list":
                self.write_json(200, list_apps_json(ROOT_DIR))
                return
            if not app_name:
                self.write_json(400, {\"success\": False, \"error\": "app name is required"})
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
            if view == "doctor":
                self.write_json(200, app_doctor_json(ROOT_DIR, app_name))
                return
            if view == "diff":
                self.write_json(200, app_diff_json(ROOT_DIR, app_name))
                return
            if view == "metrics":
                self.write_json(200, app_metrics_json(ROOT_DIR, app_name))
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
            if view == "build":
                self.write_json(200, app_build_status_json(ROOT_DIR, app_name))
                return
            self.write_json(404, {\"success\": False, \"error\": "not found"})
        except FileNotFoundError as exc:
            self.write_json(404, {\"success\": False, \"error\": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {\"success\": False, \"error\": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_app_operation(self, app_name: str, operation: str) -> None:
        try:
            body = self.read_json()
            if self.wants_operation_response(body):
                operation_type = f"app.{operation if operation != 'delete' else 'delete'}"
                params = self.operation_params(body)
                self.write_json(
                    202,
                    create_operation_json(
                        ROOT_DIR,
                        {
                            "type": operation_type,
                            "target": {"name": app_name},
                            "params": params,
                            **self.operation_execution_fields(body),
                        },
                    ),
                )
                return
            if operation == "build":
                self.write_json(200, build_app_json(ROOT_DIR, app_name))
                return
            if operation == "deploy":
                self.write_json(200, deploy_app_json(ROOT_DIR, app_name))
                return
            if operation == "restart":
                self.write_json(200, restart_app_json(ROOT_DIR, app_name))
                return
            if operation == "refresh":
                self.write_json(200, refresh_app_json(ROOT_DIR, app_name))
                return
            if operation == "delete":
                self.write_json(200, delete_app_json(ROOT_DIR, app_name, purge=bool(body.get("purge", False))))
                return
            self.write_json(404, {\"success\": False, \"error\": "not found"})
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_project_operation(self, project_name: str, operation: str) -> None:
        try:
            body = self.read_json()
            if self.wants_operation_response(body):
                operation_type = f"project.{operation if operation != 'delete' else 'delete'}"
                params = self.operation_params(body)
                self.write_json(
                    202,
                    create_operation_json(
                        ROOT_DIR,
                        {
                            "type": operation_type,
                            "target": {"name": project_name},
                            "params": params,
                            **self.operation_execution_fields(body),
                        },
                    ),
                )
                return
            if operation == "deploy":
                self.write_json(200, deploy_project_json(ROOT_DIR, project_name))
                return
            if operation == "delete":
                self.write_json(200, delete_project_json(ROOT_DIR, project_name, purge=bool(body.get("purge", False))))
                return
            self.write_json(404, {\"success\": False, \"error\": "not found"})
        except FileNotFoundError as exc:
            self.write_json(404, {"success": False, "error": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {"success": False, "error": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {"success": False, "error": str(exc)})

    def handle_project_readonly(self, project_name: str | None, view: str) -> None:
        try:
            if view == "list":
                self.write_json(200, list_projects_json(ROOT_DIR))
                return
            if not project_name:
                self.write_json(400, {\"success\": False, \"error\": "project name is required"})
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
            self.write_json(404, {\"success\": False, \"error\": "not found"})
        except FileNotFoundError as exc:
            self.write_json(404, {\"success\": False, \"error\": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {\"success\": False, \"error\": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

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
            self.write_json(404, {\"success\": False, \"error\": str(exc)})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_project_service_info(self, project_name: str, service_type: str | None) -> None:
        try:
            if not service_type:
                self.write_json(400, {\"success\": False, \"error\": "service type is required"})
                return
            self.write_json(200, service_info_json(ROOT_DIR, project_name, service_type))
        except FileNotFoundError as exc:
            self.write_json(404, {\"success\": False, \"error\": str(exc)})
        except subprocess.TimeoutExpired:
            self.write_json(504, {\"success\": False, \"error\": "control-plane runtime command timed out"})
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def handle_project_service_action(
        self,
        project_name: str,
        service_type: str | None,
        action: str,
    ) -> None:
        try:
            body = self.read_json()
            if self.wants_operation_response(body):
                params = self.operation_params(body)
                if service_type:
                    params.setdefault("serviceType", service_type)
                if action == "add":
                    operation_type = "project.service.add"
                elif action == "remove":
                    operation_type = "project.service.remove"
                elif action == "attach":
                    operation_type = "project.service.attach"
                elif action == "detach":
                    operation_type = "project.service.detach"
                else:
                    self.write_json(404, {\"success\": False, \"error\": "not found"})
                    return
                self.write_json(
                    202,
                    create_operation_json(
                        ROOT_DIR,
                        {
                            "type": operation_type,
                            "target": {"name": project_name},
                            "params": params,
                            **self.operation_execution_fields(body),
                        },
                    ),
                )
                return

            if action == "add":
                candidate_service_type = body.get("serviceType")
                mode = body.get("mode")
                options = body.get("options", [])
                if not isinstance(candidate_service_type, str) or not candidate_service_type:
                    self.write_json(400, {"success": False, "error": "serviceType is required"})
                    return
                if not isinstance(mode, str) or not mode:
                    self.write_json(400, {"success": False, "error": "mode is required"})
                    return
                if not isinstance(options, list):
                    self.write_json(400, {"success": False, "error": "options must be a list"})
                    return
                self.write_json(
                    200,
                    add_service_json(
                        ROOT_DIR,
                        project_name,
                        candidate_service_type,
                        mode,
                        [str(item) for item in options],
                    ),
                )
                return

            if not service_type:
                self.write_json(400, {"success": False, "error": "service type is required"})
                return

            if action == "info":
                self.write_json(200, service_info_json(ROOT_DIR, project_name, service_type))
                return

            if action == "remove":
                self.write_json(200, remove_service_json(ROOT_DIR, project_name, service_type))
                return

            if action == "attach":
                app_name = body.get("appName")
                if not isinstance(app_name, str) or not app_name:
                    self.write_json(400, {"success": False, "error": "appName is required"})
                    return
                alias = body.get("alias")
                theme = body.get("theme")
                self.write_json(
                    200,
                    attach_service_json(
                        ROOT_DIR,
                        project_name,
                        service_type,
                        app_name,
                        alias if isinstance(alias, str) and alias else None,
                        theme if isinstance(theme, dict) else None,
                    ),
                )
                return

            if action == "detach":
                app_name = body.get("appName")
                if not isinstance(app_name, str) or not app_name:
                    self.write_json(400, {"success": False, "error": "appName is required"})
                    return
                self.write_json(200, detach_service_json(ROOT_DIR, project_name, service_type, app_name))
                return

            self.write_json(404, {\"success\": False, \"error\": "not found"})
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
                    create_operation_json(
                        ROOT_DIR,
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
                self.write_json(400, {\"success\": False, \"error\": "kind must be app or project"})
                return

            if isinstance(body.get("yaml"), str):
                result = validate_contract_yaml(body["yaml"], kind, ROOT_DIR)
            elif isinstance(body.get("path"), str):
                result = validate_contract_file(body["path"], kind, ROOT_DIR)
            else:
                self.write_json(400, {\"success\": False, \"error\": "request must include yaml or path"})
                return

            self.write_json(200, validation_result_dict(result))
        except Exception as exc:
            self.write_json(500, {\"success\": False, \"error\": str(exc)})

    def read_json(self) -> dict[str, Any]:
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


def run(host: str = "127.0.0.1", port: int = 8787) -> None:
    server = ThreadingHTTPServer((host, port), ControlPlaneHandler)
    print(f"paas-control-plane listening on http://{host}:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    run()
