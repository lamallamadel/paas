from __future__ import annotations

import json
import os
import shutil
import socket
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .app_operations import build_app_json, delete_app_json, deploy_app_json, refresh_app_json, restart_app_json
from .platform_actions import platform_restart_json
from .project_create import create_project_json
from .project_operations import delete_project_json, deploy_project_json
from .project_services import add_service_json, attach_service_json, detach_service_json, remove_service_json
from .project_contract import add_app_ref_to_project_contract, project_app_ref_result_dict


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


def _operation_lock_dir(root: Path, operation_id: str) -> Path:
    if not operation_id.startswith("op_"):
        raise OperationNotFound(operation_id)
    return _operations_dir(root) / f"{operation_id}.lock"


def _worker_id() -> str:
    configured = os.environ.get("PAAS_WORKER_ID")
    if configured:
        return configured
    return f"{socket.gethostname()}:{os.getpid()}"


def _lock_ttl_seconds() -> int:
    raw = os.environ.get("PAAS_OPERATION_LOCK_TTL_SECONDS", "900")
    try:
        value = int(raw)
    except ValueError:
        value = 900
    if value < 1:
        return 1
    if value > 86400:
        return 86400
    return value


def _parse_iso_datetime(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _lock_owner_path(lock_dir: Path) -> Path:
    return lock_dir / "owner.json"


def _read_lock_owner(lock_dir: Path) -> dict[str, Any]:
    owner_path = _lock_owner_path(lock_dir)
    try:
        payload = json.loads(owner_path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    return payload if isinstance(payload, dict) else {}


def _lock_is_stale(lock_dir: Path) -> bool:
    ttl = _lock_ttl_seconds()
    owner = _read_lock_owner(lock_dir)
    acquired_at = _parse_iso_datetime(owner.get("acquiredAt"))
    if acquired_at is not None:
        return datetime.now(timezone.utc) - acquired_at > timedelta(seconds=ttl)

    # A newly-created lock directory may exist before owner.json is written.
    # Do not treat a missing/corrupt owner file as stale until the directory
    # itself is older than the configured TTL.
    try:
        lock_age = datetime.now(timezone.utc) - datetime.fromtimestamp(lock_dir.stat().st_mtime, timezone.utc)
    except OSError:
        return False
    return lock_age > timedelta(seconds=ttl)


def _write_lock_owner(lock_dir: Path, operation_id: str, worker_id: str) -> bool:
    owner = {
        "operationId": operation_id,
        "workerId": worker_id,
        "acquiredAt": _now(),
        "ttlSeconds": _lock_ttl_seconds(),
    }
    try:
        _lock_owner_path(lock_dir).write_text(json.dumps(owner, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    except FileNotFoundError:
        return False
    return True


def _acquire_operation_lock(root: Path, operation_id: str, worker_id: str) -> bool:
    lock_dir = _operation_lock_dir(root, operation_id)
    try:
        lock_dir.mkdir(mode=0o770)
        if not _write_lock_owner(lock_dir, operation_id, worker_id):
            _release_operation_lock(root, operation_id)
            return False
        return True
    except FileExistsError:
        if not _lock_is_stale(lock_dir):
            return False

    shutil.rmtree(lock_dir, ignore_errors=True)

    try:
        lock_dir.mkdir(mode=0o770)
    except FileExistsError:
        return False

    if not _write_lock_owner(lock_dir, operation_id, worker_id):
        _release_operation_lock(root, operation_id)
        return False
    return True


def _release_operation_lock(root: Path, operation_id: str) -> None:
    shutil.rmtree(_operation_lock_dir(root, operation_id), ignore_errors=True)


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


def _service_type(target: dict[str, Any], params: dict[str, Any]) -> str:
    service_type = _string(target.get("serviceType")) or _string(target.get("service")) or _string(params.get("serviceType")) or _string(params.get("service"))
    if not service_type:
        raise ValueError("operation serviceType is required")
    return service_type


def _app_name(target: dict[str, Any], params: dict[str, Any]) -> str:
    app_name = _string(target.get("appName")) or _string(target.get("app")) or _string(params.get("appName")) or _string(params.get("app"))
    if not app_name:
        raise ValueError("operation appName is required")
    return app_name


def _options(params: dict[str, Any]) -> list[str]:
    raw = params.get("options", [])
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ValueError("operation options must be a list")
    return [str(item) for item in raw]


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

    if operation_type == "project.service.add":
        mode = _string(params.get("mode"))
        if not mode:
            raise ValueError("operation service mode is required")
        return add_service_json(root, _target_name(target, params), _service_type(target, params), mode, _options(params))
    if operation_type == "project.service.remove":
        return remove_service_json(root, _target_name(target, params), _service_type(target, params))
    if operation_type == "project.service.attach":
        alias = params.get("alias")
        theme = params.get("theme")
        return attach_service_json(
            root,
            _target_name(target, params),
            _service_type(target, params),
            _app_name(target, params),
            alias if isinstance(alias, str) and alias else None,
            theme if isinstance(theme, dict) else None,
        )
    if operation_type == "project.service.detach":
        return detach_service_json(root, _target_name(target, params), _service_type(target, params), _app_name(target, params))

    if operation_type == "project.app.addRef":
        body = dict(params)
        body["projectName"] = _target_name(target, params)
        result = add_app_ref_to_project_contract(body, root, write=bool(body.get("write", False)))
        return project_app_ref_result_dict(result)

    raise ValueError(f"unsupported operation type: {operation_type}")


def _new_operation_record(operation_id: str, operation_type: str, target: dict[str, Any], params: dict[str, Any], execution: str) -> dict[str, Any]:
    return {
        "operationId": operation_id,
        "type": operation_type,
        "status": "accepted",
        "execution": execution,
        "target": target,
        "params": params,
        "createdAt": _now(),
        "updatedAt": _now(),
        "result": None,
        "error": None,
    }


def run_operation_json(root: Path, operation_id: str, worker_id: str | None = None) -> dict[str, Any]:
    operation = get_operation_json(root, operation_id)
    status = operation.get("status")

    if status != "accepted":
        return operation

    lease_worker_id = worker_id or _worker_id()
    if not _acquire_operation_lock(root, operation_id, lease_worker_id):
        return get_operation_json(root, operation_id)

    try:
        operation = get_operation_json(root, operation_id)
        if operation.get("status") != "accepted":
            return operation

        lease_acquired_at = _now()
        operation["status"] = "running"
        operation["startedAt"] = operation.get("startedAt") or lease_acquired_at
        operation["leaseWorkerId"] = lease_worker_id
        operation["leaseAcquiredAt"] = lease_acquired_at
        operation["updatedAt"] = lease_acquired_at
        _write_operation(root, operation)

        try:
            target = operation.get("target", {})
            params = operation.get("params", {})
            if not isinstance(target, dict):
                raise ValueError("operation target must be an object")
            if not isinstance(params, dict):
                raise ValueError("operation params must be an object")

            result = _execute_operation(root, str(operation["type"]), target, params)
            failed = isinstance(result, dict) and (result.get("success") is False or bool(result.get("error")))
            operation["status"] = "failed" if failed else "succeeded"
            operation["result"] = result
            operation["error"] = result.get("error") if failed and isinstance(result, dict) else None
        except Exception as exc:
            operation["status"] = "failed"
            operation["result"] = None
            operation["error"] = str(exc)

        finished_at = _now()
        operation["finishedAt"] = finished_at
        operation["leaseReleasedAt"] = finished_at
        operation["updatedAt"] = finished_at
        return _write_operation(root, operation)
    finally:
        _release_operation_lock(root, operation_id)

def reconcile_operations_json(root: Path, limit: int = 10) -> dict[str, Any]:
    if limit < 1:
        limit = 1
    if limit > 100:
        limit = 100

    listed = list_operations_json(root, limit=limit, status="accepted")
    reconciled: list[dict[str, Any]] = []

    for operation in listed.get("operations", []):
        operation_id = operation.get("operationId")
        if not isinstance(operation_id, str):
            continue
        result = run_operation_json(root, operation_id)
        if result.get("status") in {"succeeded", "failed"}:
            reconciled.append(result)

    return {
        "status": "ok",
        "reconciled": len(reconciled),
        "operations": reconciled,
        "limit": limit,
    }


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

    execution = body.get("execution")
    if execution is None:
        execution = body.get("mode")
    async_requested = body.get("async") is True or execution == "async"
    execution_mode = "async" if async_requested else "sync"

    operation_id = f"op_{uuid.uuid4().hex}"
    operation = _new_operation_record(operation_id, operation_type, target, params, execution_mode)
    _write_operation(root, operation)

    if async_requested:
        return operation

    return run_operation_json(root, operation_id)

def list_operations_json(root: Path, limit: int = 50, status: str | None = None) -> dict[str, Any]:
    if limit < 1:
        limit = 1
    if limit > 200:
        limit = 200

    operations: list[dict[str, Any]] = []
    for path in _operations_dir(root).glob("op_*.json"):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue

        if not isinstance(payload, dict):
            continue

        if status and payload.get("status") != status:
            continue

        operations.append(payload)

    operations.sort(
        key=lambda item: str(item.get("createdAt") or item.get("updatedAt") or ""),
        reverse=True,
    )

    return {
        "operations": operations[:limit],
        "count": min(len(operations), limit),
        "total": len(operations),
        "limit": limit,
        "status": status,
    }
