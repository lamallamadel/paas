from __future__ import annotations

import json
import os
import shutil
import socket
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from .app_operations import (
    build_app_json,
    delete_app_json,
    deploy_app_json,
    refresh_app_json,
    release_app_json,
    restart_app_json,
    rollback_app_json,
)
from . import project_access
from .contract_registry import create_once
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


def operation_target_name(target: dict[str, Any], params: dict[str, Any]) -> str:
    name = _string(target.get("name")) or _string(target.get("appName")) or _string(target.get("projectName")) or _string(params.get("name")) or _string(params.get("appName")) or _string(params.get("projectName"))
    if not name:
        raise ValueError("operation target name is required")
    return name


def _texts(params: dict[str, Any], key: str) -> dict[str, str] | None:
    value = params.get(key)
    if value is None:
        return None
    if not isinstance(value, dict) or not all(isinstance(item, str) for item in value.values()):
        raise ValueError(f"{key} must only contain texts")
    return value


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


def _execute_operation(
    root: Path, operation_type: str, target: dict[str, Any], params: dict[str, Any], actor: str | None = None,
    actor_id: str | None = None,
) -> dict[str, Any]:
    if operation_type == "platform.restart":
        name = operation_target_name(target, params)
        namespace = _string(target.get("namespace")) or _string(params.get("namespace"))
        return platform_restart_json(root, name, namespace=namespace, dry_run=params.get("dryRun") is True)

    if operation_type == "app.build":
        return build_app_json(root, operation_target_name(target, params))
    if operation_type == "app.deploy":
        return deploy_app_json(root, operation_target_name(target, params), actor=actor)
    if operation_type == "app.rollback":
        revision = params.get("revision")
        if type(revision) is not int:
            raise ValueError("operation revision must be an integer")
        return rollback_app_json(root, operation_target_name(target, params), revision, actor=actor)
    if operation_type == "app.release":
        return release_app_json(root, operation_target_name(target, params), image=params.get("image"), actor=actor)
    if operation_type == "app.restart":
        return restart_app_json(root, operation_target_name(target, params))
    if operation_type == "app.refresh":
        return refresh_app_json(root, operation_target_name(target, params), actor=actor)
    if operation_type == "app.delete":
        return delete_app_json(root, operation_target_name(target, params), purge=params.get("purge") is True)

    if operation_type == "project.create":
        name = operation_target_name(target, params)
        profile = params.get("profile")
        result = create_project_json(root, name, profile if isinstance(profile, str) else None)
        project_access.project_created(root, name, actor_id)
        return result
    if operation_type == "project.deploy":
        return deploy_project_json(root, operation_target_name(target, params), actor=actor)
    if operation_type == "project.delete":
        return delete_project_json(root, operation_target_name(target, params), purge=params.get("purge") is True)

    if operation_type == "project.service.add":
        mode = _string(params.get("mode"))
        if not mode:
            raise ValueError("operation service mode is required")
        return add_service_json(root, operation_target_name(target, params), _service_type(target, params), mode, _options(params))
    if operation_type == "project.service.remove":
        return remove_service_json(root, operation_target_name(target, params), _service_type(target, params))
    if operation_type == "project.service.attach":
        alias = params.get("alias")
        theme = params.get("theme")
        return attach_service_json(
            root,
            operation_target_name(target, params),
            _service_type(target, params),
            _app_name(target, params),
            alias if isinstance(alias, str) and alias else None,
            theme if isinstance(theme, dict) else None,
            _texts(params, "variables"),
            _texts(params, "values"),
        )
    if operation_type == "project.service.detach":
        return detach_service_json(root, operation_target_name(target, params), _service_type(target, params), _app_name(target, params))

    if operation_type == "project.app.addRef":
        body = dict(params)
        body["projectName"] = operation_target_name(target, params)
        result = add_app_ref_to_project_contract(body, root, write=bool(body.get("write", False)))
        return project_app_ref_result_dict(result)

    raise ValueError(f"unsupported operation type: {operation_type}")


def _new_operation_record(operation_id: str, operation_type: str, target: dict[str, Any], params: dict[str, Any], execution: str, actor: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "operationId": operation_id,
        "type": operation_type,
        "actor": (actor or {}).get("sub"),
        "actorName": (actor or {}).get("name"),
        "project": (actor or {}).get("project"),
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

            result = _execute_operation(
                root, str(operation["type"]), target, params, operation.get("actorName") or operation.get("actor"),
                operation.get("actor"))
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


def create_operation_json(root: Path, body: dict[str, Any], actor: dict[str, Any] | None = None) -> dict[str, Any]:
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

    execution_mode = "async"

    operation_id = f"op_{uuid.uuid4().hex}"
    operation = _new_operation_record(operation_id, operation_type, target, params, execution_mode, actor)
    _write_operation(root, operation)

    return operation

def list_operations_json(
    root: Path, limit: int = 50, status: str | None = None, visible: Callable[[dict[str, Any]], bool] | None = None
) -> dict[str, Any]:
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

        if visible is None or visible(payload):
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


# --- Operation store backend dispatch -------------------------------------------------
#
# The file backend remains the default and canonical V0 store.
# The postgres backend is opt-in through:
#
#   PAAS_OPERATION_STORE_BACKEND=postgres
#
# It is intentionally implemented as an internal backend here first so the
# public control-plane/server/worker surface stays stable while the storage
# model evolves toward DB-backed leasing and multi-worker semantics.

_file_get_operation_json = get_operation_json
_file_create_operation_json = create_operation_json
_file_list_operations_json = list_operations_json
_file_run_operation_json = run_operation_json
_file_reconcile_operations_json = reconcile_operations_json


def _operation_store_backend() -> str:
    backend = os.environ.get("PAAS_OPERATION_STORE_BACKEND", "file").strip().lower()
    if backend not in {"file", "postgres"}:
        raise ValueError(f"unsupported operation store backend: {backend}")
    return backend


def _pg_table_name() -> str:
    table = os.environ.get("PAAS_OPERATION_STORE_TABLE", "paas_operations").strip()
    if not table or not all(ch.isalnum() or ch == "_" for ch in table):
        raise ValueError(f"invalid operation store table name: {table!r}")
    return table


def _pg_env(name: str, *aliases: str, default: str | None = None, required: bool = False) -> str | None:
    for key in (name, *aliases):
        value = os.environ.get(key)
        if value:
            return value
    if required and default is None:
        raise ValueError(f"missing required postgres configuration: {name}")
    return default


def _pg_connect():
    import pg8000.dbapi

    host = _pg_env("PAAS_OPERATIONS_POSTGRES_HOST", "POSTGRES_HOST", "PGHOST", default="postgres.platform-shared.svc.cluster.local")
    port_raw = _pg_env("PAAS_OPERATIONS_POSTGRES_PORT", "POSTGRES_PORT", "PGPORT", default="5432")
    database = _pg_env("PAAS_OPERATIONS_POSTGRES_DB", "POSTGRES_DB", "PGDATABASE", required=True)
    user = _pg_env("PAAS_OPERATIONS_POSTGRES_USER", "POSTGRES_USER", "PGUSER", required=True)
    password = _pg_env("PAAS_OPERATIONS_POSTGRES_PASSWORD", "POSTGRES_PASSWORD", "PGPASSWORD", required=True)

    try:
        port = int(port_raw or "5432")
    except ValueError as exc:
        raise ValueError(f"invalid postgres port: {port_raw}") from exc

    return pg8000.dbapi.connect(
        host=host,
        port=port,
        database=database,
        user=user,
        password=password,
    )


@create_once
def _pg_ensure_schema(conn: Any) -> None:
    table = _pg_table_name()
    cursor = conn.cursor()
    cursor.execute(
        f"""
        CREATE TABLE IF NOT EXISTS {table} (
          operation_id TEXT PRIMARY KEY,
          operation_type TEXT NOT NULL,
          status TEXT NOT NULL,
          execution TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          started_at TEXT,
          finished_at TEXT,
          lease_worker_id TEXT,
          lease_acquired_at TEXT,
          lease_released_at TEXT,
          payload TEXT NOT NULL
        )
        """
    )
    cursor.execute(f"CREATE INDEX IF NOT EXISTS {table}_status_created_idx ON {table} (status, created_at DESC)")
    cursor.execute(f"CREATE INDEX IF NOT EXISTS {table}_lease_idx ON {table} (status, lease_acquired_at)")
    conn.commit()


def _pg_payload(row: Any, operation_id: str) -> dict[str, Any]:
    if row is None:
        raise OperationNotFound(operation_id)
    raw = row[0]
    payload = json.loads(raw)
    if not isinstance(payload, dict):
        raise ValueError(f"invalid operation payload: {operation_id}")
    return payload


def _pg_write_operation(conn: Any, operation: dict[str, Any]) -> dict[str, Any]:
    table = _pg_table_name()
    cursor = conn.cursor()

    operation_id = str(operation["operationId"])
    payload = json.dumps(operation, indent=2, sort_keys=True)

    cursor.execute(
        f"""
        INSERT INTO {table} (
          operation_id,
          operation_type,
          status,
          execution,
          created_at,
          updated_at,
          started_at,
          finished_at,
          lease_worker_id,
          lease_acquired_at,
          lease_released_at,
          payload
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (operation_id) DO UPDATE SET
          operation_type = EXCLUDED.operation_type,
          status = EXCLUDED.status,
          execution = EXCLUDED.execution,
          updated_at = EXCLUDED.updated_at,
          started_at = EXCLUDED.started_at,
          finished_at = EXCLUDED.finished_at,
          lease_worker_id = EXCLUDED.lease_worker_id,
          lease_acquired_at = EXCLUDED.lease_acquired_at,
          lease_released_at = EXCLUDED.lease_released_at,
          payload = EXCLUDED.payload
        """,
        (
            operation_id,
            str(operation["type"]),
            str(operation["status"]),
            str(operation["execution"]),
            str(operation.get("createdAt") or _now()),
            str(operation.get("updatedAt") or _now()),
            operation.get("startedAt"),
            operation.get("finishedAt"),
            operation.get("leaseWorkerId"),
            operation.get("leaseAcquiredAt"),
            operation.get("leaseReleasedAt"),
            payload,
        ),
    )
    return operation


def _pg_get_operation_json(root: Path, operation_id: str) -> dict[str, Any]:
    if not operation_id.startswith("op_"):
        raise OperationNotFound(operation_id)

    conn = _pg_connect()
    try:
        _pg_ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(f"SELECT payload FROM {_pg_table_name()} WHERE operation_id = %s", (operation_id,))
        return _pg_payload(cursor.fetchone(), operation_id)
    finally:
        conn.close()


def _pg_create_operation_json(root: Path, body: dict[str, Any], actor: dict[str, Any] | None = None) -> dict[str, Any]:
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

    execution_mode = "async"

    operation_id = f"op_{uuid.uuid4().hex}"
    operation = _new_operation_record(operation_id, operation_type, target, params, execution_mode, actor)

    conn = _pg_connect()
    try:
        _pg_ensure_schema(conn)
        _pg_write_operation(conn, operation)
        conn.commit()
    finally:
        conn.close()

    return operation


def _pg_list_operations_json(
    root: Path, limit: int = 50, status: str | None = None, visible: Callable[[dict[str, Any]], bool] | None = None
) -> dict[str, Any]:
    if limit < 1:
        limit = 1
    if limit > 200:
        limit = 200

    # Those of a person are found among the most recent ones.
    searched = limit if visible is None else 5000
    table = _pg_table_name()
    conn = _pg_connect()
    try:
        _pg_ensure_schema(conn)
        cursor = conn.cursor()
        if status:
            cursor.execute(f"SELECT payload FROM {table} WHERE status = %s ORDER BY created_at DESC LIMIT {searched}", (status,))
            total_cursor = conn.cursor()
            total_cursor.execute(f"SELECT count(*) FROM {table} WHERE status = %s", (status,))
        else:
            cursor.execute(f"SELECT payload FROM {table} ORDER BY created_at DESC LIMIT {searched}")
            total_cursor = conn.cursor()
            total_cursor.execute(f"SELECT count(*) FROM {table}")

        operations = []
        for row in cursor.fetchall():
            payload = json.loads(row[0])
            if isinstance(payload, dict):
                operations.append(payload)

        total_row = total_cursor.fetchone()
        total = int(total_row[0]) if total_row else len(operations)
        if visible is not None:
            operations = [operation for operation in operations if visible(operation)]
            total, operations = len(operations), operations[:limit]

        return {
            "operations": operations,
            "count": len(operations),
            "total": total,
            "limit": limit,
            "status": status,
        }
    finally:
        conn.close()


def _pg_claim_operation(conn: Any, operation_id: str, worker_id: str) -> dict[str, Any] | None:
    table = _pg_table_name()
    cursor = conn.cursor()

    cursor.execute(f"SELECT payload FROM {table} WHERE operation_id = %s", (operation_id,))
    operation = _pg_payload(cursor.fetchone(), operation_id)

    status = operation.get("status")
    if status not in {"accepted", "running"}:
        return operation

    now = _now()
    stale_cutoff = (datetime.now(timezone.utc) - timedelta(seconds=_lock_ttl_seconds())).isoformat()

    operation["status"] = "running"
    operation["startedAt"] = operation.get("startedAt") or now
    operation["leaseWorkerId"] = worker_id
    operation["leaseAcquiredAt"] = now
    operation["updatedAt"] = now

    payload = json.dumps(operation, indent=2, sort_keys=True)

    cursor.execute(
        f"""
        UPDATE {table}
        SET
          status = %s,
          updated_at = %s,
          started_at = %s,
          lease_worker_id = %s,
          lease_acquired_at = %s,
          payload = %s
        WHERE operation_id = %s
          AND (
            status = 'accepted'
            OR (
              status = 'running'
              AND lease_acquired_at IS NOT NULL
              AND lease_acquired_at < %s
              AND finished_at IS NULL
            )
          )
        """,
        (
            "running",
            now,
            operation.get("startedAt"),
            worker_id,
            now,
            payload,
            operation_id,
            stale_cutoff,
        ),
    )

    if cursor.rowcount != 1:
        conn.rollback()
        cursor = conn.cursor()
        cursor.execute(f"SELECT payload FROM {table} WHERE operation_id = %s", (operation_id,))
        return _pg_payload(cursor.fetchone(), operation_id)

    conn.commit()
    return operation


def _pg_finish_operation(root: Path, operation: dict[str, Any]) -> dict[str, Any]:
    try:
        target = operation.get("target", {})
        params = operation.get("params", {})
        if not isinstance(target, dict):
            raise ValueError("operation target must be an object")
        if not isinstance(params, dict):
            raise ValueError("operation params must be an object")

        result = _execute_operation(
                root, str(operation["type"]), target, params, operation.get("actorName") or operation.get("actor"),
                operation.get("actor"))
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

    conn = _pg_connect()
    try:
        _pg_ensure_schema(conn)
        _pg_write_operation(conn, operation)
        conn.commit()
        return operation
    finally:
        conn.close()


def _pg_run_operation_json(root: Path, operation_id: str, worker_id: str | None = None) -> dict[str, Any]:
    lease_worker_id = worker_id or _worker_id()

    conn = _pg_connect()
    try:
        _pg_ensure_schema(conn)
        claimed = _pg_claim_operation(conn, operation_id, lease_worker_id)
    finally:
        conn.close()

    if claimed is None:
        return _pg_get_operation_json(root, operation_id)

    if claimed.get("status") != "running" or claimed.get("leaseWorkerId") != lease_worker_id:
        return claimed

    return _pg_finish_operation(root, claimed)


def _pg_claimable_operation_ids(limit: int) -> list[str]:
    if limit < 1:
        limit = 1
    if limit > 100:
        limit = 100

    table = _pg_table_name()
    stale_cutoff = (datetime.now(timezone.utc) - timedelta(seconds=_lock_ttl_seconds())).isoformat()

    conn = _pg_connect()
    try:
        _pg_ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(
            f"""
            SELECT operation_id
            FROM {table}
            WHERE status = 'accepted'
               OR (
                    status = 'running'
                    AND lease_acquired_at IS NOT NULL
                    AND lease_acquired_at < %s
                    AND finished_at IS NULL
                  )
            ORDER BY created_at ASC
            LIMIT {limit}
            """,
            (stale_cutoff,),
        )
        return [str(row[0]) for row in cursor.fetchall()]
    finally:
        conn.close()


def _pg_reconcile_operations_json(root: Path, limit: int = 10) -> dict[str, Any]:
    if limit < 1:
        limit = 1
    if limit > 100:
        limit = 100

    reconciled: list[dict[str, Any]] = []

    for operation_id in _pg_claimable_operation_ids(limit):
        result = _pg_run_operation_json(root, operation_id)
        if result.get("status") in {"succeeded", "failed"}:
            reconciled.append(result)

    return {
        "status": "ok",
        "reconciled": len(reconciled),
        "operations": reconciled,
        "limit": limit,
    }


def get_operation_json(root: Path, operation_id: str) -> dict[str, Any]:
    if _operation_store_backend() == "postgres":
        return _pg_get_operation_json(root, operation_id)
    return _file_get_operation_json(root, operation_id)


def create_operation_json(root: Path, body: dict[str, Any], actor: dict[str, Any] | None = None) -> dict[str, Any]:
    if _operation_store_backend() == "postgres":
        return _pg_create_operation_json(root, body, actor)
    return _file_create_operation_json(root, body, actor)


def list_operations_json(
    root: Path, limit: int = 50, status: str | None = None, visible: Callable[[dict[str, Any]], bool] | None = None
) -> dict[str, Any]:
    if _operation_store_backend() == "postgres":
        return _pg_list_operations_json(root, limit=limit, status=status, visible=visible)
    return _file_list_operations_json(root, limit=limit, status=status, visible=visible)


def run_operation_json(root: Path, operation_id: str, worker_id: str | None = None) -> dict[str, Any]:
    if _operation_store_backend() == "postgres":
        return _pg_run_operation_json(root, operation_id, worker_id=worker_id)
    return _file_run_operation_json(root, operation_id, worker_id=worker_id)


def reconcile_operations_json(root: Path, limit: int = 10) -> dict[str, Any]:
    if _operation_store_backend() == "postgres":
        return _pg_reconcile_operations_json(root, limit=limit)
    return _file_reconcile_operations_json(root, limit=limit)
