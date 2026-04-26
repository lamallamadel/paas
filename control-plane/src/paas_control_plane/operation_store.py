from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .app_operations import build_app_json, delete_app_json, deploy_app_json, refresh_app_json, restart_app_json
from .platform_actions import platform_restart_json
from .project_create import create_project_json
from .project_operations import delete_project_json, deploy_project_json


class OperationNotFound(FileNotFoundError):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _operations_dir(root: Path) -> Path:
    override = os.environ.get("PAAS_OPERATIONS_DIR")
    path = Path(override) if override else root / ".paas" / "operations"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _operation_path(root: Path, operation_id: str) -> Path:
    if not operation_id.startswith("op_"):
        raise OperationNotFound(operation_id)
    return _operations_dir(root) / f"{operation_id}.json"


def _write_operation(root: Path, operation: dict[str, Any]) -> dict[str, Any]:
    operation_id = str(operation["operationId"])
    path = _operation_path(root, operation_id)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(operation, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    tmp.replace(path)
    return operation


def get_operation_json(root: Path, operation_id: str) -> dict[str, Any]:
    path = _operation_path(root, operation_id)
    if not path.exists():
        raise OperationNotFound(operation_id)
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"invalid operation payload: {operation_id}")
    return payload


def _string(value: Any) -> str | None:
    return value if isinstance(value, str) and value else None


def _target_name(target: dict[str, Any], params: dict[str, Any]) -> str:
    name = _string(target.get("name")) or _string(target.get("appName")) or _string(target.get("projectName")) or _string(params.get("name")) or _string(params.get("appName")) or _string(params.get("projectName"))
    if not name:
        raise ValueError("operation target name is required")
    return name


def _execute_operation(root: Path, operation_type: str, target: dict[str, Any], params: dict[str, Any]) -> dict[str, Any]:
    if operation_type == "platform.restart":
        name = _target_name(target, params)
        return platform_restart_json(root, name, dry_run=params.get("dryRun") is True)

    if operation_type == "app.build":
        return build_app_json(root, _target_name(target, params))
    if operation_type == "app.deploy":
        return deploy_app_json(root, _target_name(target, params))
    if operation_type == "app.restart":
        return restart_app_json(root, _target_name(target, params))
    if operation_type == "app.refresh":
        return refresh_app_json(root, _target_name(target, params))
    if operation_type == "app.delete":
        return delete_app_json(root, _target_name(target, params), purge=params.get("purge") is True)

    if operation_type == "project.create":
        name = _target_name(target, params)
        profile = params.get("profile")
        return create_project_json(root, name, profile if isinstance(profile, str) else None)
    if operation_type == "project.deploy":
        return deploy_project_json(root, _target_name(target, params))
    if operation_type == "project.delete":
        return delete_project_json(root, _target_name(target, params), purge=params.get("purge") is True)

    raise ValueError(f"unsupported operation type: {operation_type}")


def create_operation_json(root: Path, body: dict[str, Any]) -> dict[str, Any]:
    operation_type = body.get("type")
    if not isinstance(operation_type, str) or not operation_type:
        raise ValueError("operation type is required")

    target = body.get("target", {})
    if target is None:
        target = {}
    if not isinstance(target, dict):
        raise ValueError("operation target must be an object")

    params = body.get("params", {})
    if params is None:
        params = {}
    if not isinstance(params, dict):
        raise ValueError("operation params must be an object")

    operation_id = f"op_{uuid.uuid4().hex}"
    operation: dict[str, Any] = {
        "operationId": operation_id,
        "type": operation_type,
        "status": "accepted",
        "target": target,
        "params": params,
        "createdAt": _now(),
        "updatedAt": _now(),
        "result": None,
        "error": None,
    }
    _write_operation(root, operation)

    operation["status"] = "running"
    operation["startedAt"] = _now()
    operation["updatedAt"] = _now()
    _write_operation(root, operation)

    try:
        result = _execute_operation(root, operation_type, target, params)
        failed = isinstance(result, dict) and (result.get("success") is False or bool(result.get("error")))
        operation["status"] = "failed" if failed else "succeeded"
        operation["result"] = result
        operation["error"] = result.get("error") if failed and isinstance(result, dict) else None
    except Exception as exc:
        operation["status"] = "failed"
        operation["result"] = None
        operation["error"] = str(exc)

    operation["finishedAt"] = _now()
    operation["updatedAt"] = _now()
    return _write_operation(root, operation)
