from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml


_DELETED_MARKER = "__PAAS_CONTRACT_DELETED__"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _enabled() -> bool:
    backend = os.environ.get("PAAS_CONTRACT_STORE_BACKEND", "").strip().lower()
    if backend:
        return backend == "postgres"
    return os.environ.get("PAAS_OPERATION_STORE_BACKEND", "").strip().lower() == "postgres"


def _table_name() -> str:
    table = os.environ.get("PAAS_CONTRACT_STORE_TABLE", "paas_contracts").strip()
    if not table or not all(ch.isalnum() or ch == "_" for ch in table):
        raise ValueError(f"invalid contract store table name: {table!r}")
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

    host = _pg_env(
        "PAAS_CONTRACTS_POSTGRES_HOST",
        "PAAS_OPERATIONS_POSTGRES_HOST",
        "POSTGRES_HOST",
        "PGHOST",
        default="postgres.platform-shared.svc.cluster.local",
    )
    port_raw = _pg_env(
        "PAAS_CONTRACTS_POSTGRES_PORT",
        "PAAS_OPERATIONS_POSTGRES_PORT",
        "POSTGRES_PORT",
        "PGPORT",
        default="5432",
    )
    database = _pg_env(
        "PAAS_CONTRACTS_POSTGRES_DB",
        "PAAS_OPERATIONS_POSTGRES_DB",
        "POSTGRES_DB",
        "PGDATABASE",
        required=True,
    )
    user = _pg_env(
        "PAAS_CONTRACTS_POSTGRES_USER",
        "PAAS_OPERATIONS_POSTGRES_USER",
        "POSTGRES_USER",
        "PGUSER",
        required=True,
    )
    password = _pg_env(
        "PAAS_CONTRACTS_POSTGRES_PASSWORD",
        "PAAS_OPERATIONS_POSTGRES_PASSWORD",
        "POSTGRES_PASSWORD",
        "PGPASSWORD",
        required=True,
    )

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


def _ensure_schema(conn: Any) -> None:
    table = _table_name()
    cursor = conn.cursor()
    cursor.execute(
        f"""
        CREATE TABLE IF NOT EXISTS {table} (
          contract_key TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          path TEXT NOT NULL,
          yaml_text TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
        """
    )
    cursor.execute(f"CREATE UNIQUE INDEX IF NOT EXISTS {table}_kind_name_idx ON {table} (kind, name)")
    cursor.execute(f"CREATE INDEX IF NOT EXISTS {table}_updated_idx ON {table} (updated_at DESC)")
    conn.commit()


def _contract_key(kind: str, name: str) -> str:
    return f"{kind}:{name}"


def _safe_target(root: Path, stored_path: str) -> Path:
    relative = Path(stored_path)
    if relative.is_absolute():
        raise ValueError(f"contract path must be relative: {stored_path}")
    target = root / relative
    root_resolved = root.resolve()
    target_resolved = target.resolve()
    if root_resolved != target_resolved and root_resolved not in target_resolved.parents:
        raise ValueError(f"contract path escapes root: {stored_path}")
    return target


def _relative_path(root: Path, path: Path) -> str:
    candidate = path
    if candidate.is_absolute():
        candidate = candidate.resolve()
        root_resolved = root.resolve()
        if root_resolved != candidate and root_resolved not in candidate.parents:
            raise ValueError(f"contract path escapes root: {path}")
        return str(candidate.relative_to(root_resolved))
    return str(candidate)


def _name_from_yaml(yaml_text: str, fallback: str) -> str:
    data = yaml.safe_load(yaml_text)
    if isinstance(data, dict) and isinstance(data.get("name"), str) and data["name"]:
        return data["name"]
    return fallback


def upsert_contract_file(root: Path, kind: str, name: str, path: Path) -> bool:
    if not _enabled():
        return False

    yaml_text = path.read_text(encoding="utf-8")
    contract_name = name or _name_from_yaml(yaml_text, path.name.removesuffix(f".{kind}.yaml"))
    stored_path = _relative_path(root, path)
    now = _now()
    table = _table_name()

    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(
            f"""
            INSERT INTO {table} (
              contract_key,
              kind,
              name,
              path,
              yaml_text,
              created_at,
              updated_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (contract_key) DO UPDATE SET
              kind = EXCLUDED.kind,
              name = EXCLUDED.name,
              path = EXCLUDED.path,
              yaml_text = EXCLUDED.yaml_text,
              updated_at = EXCLUDED.updated_at
            """,
            (
                _contract_key(kind, contract_name),
                kind,
                contract_name,
                stored_path,
                yaml_text,
                now,
                now,
            ),
        )
        conn.commit()
        return True
    finally:
        conn.close()


def restore_contract(root: Path, kind: str, name: str) -> Path | None:
    if not _enabled():
        return None

    table = _table_name()
    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(
            f"SELECT path, yaml_text FROM {table} WHERE kind = %s AND name = %s",
            (kind, name),
        )
        row = cursor.fetchone()
    finally:
        conn.close()

    if row is None:
        return None

    target = _safe_target(root, str(row[0]))
    yaml_text = str(row[1])
    if yaml_text == _DELETED_MARKER:
        target.unlink(missing_ok=True)
        return None

    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(yaml_text, encoding="utf-8")
    return target


def is_contract_deleted(root: Path, kind: str, name: str) -> bool:
    if not _enabled():
        return False

    table = _table_name()
    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(
            f"SELECT yaml_text FROM {table} WHERE kind = %s AND name = %s",
            (kind, name),
        )
        row = cursor.fetchone()
    finally:
        conn.close()

    return row is not None and str(row[0]) == _DELETED_MARKER


def delete_contract(root: Path, kind: str, name: str, path: Path | None = None) -> bool:
    if not _enabled():
        return False

    target_path = path if path is not None else root / "infra" / "platform-contract" / "examples" / f"{name}.{kind}.yaml"
    stored_path = _relative_path(root, target_path)
    now = _now()
    table = _table_name()

    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(
            f"""
            INSERT INTO {table} (
              contract_key,
              kind,
              name,
              path,
              yaml_text,
              created_at,
              updated_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (contract_key) DO UPDATE SET
              kind = EXCLUDED.kind,
              name = EXCLUDED.name,
              path = EXCLUDED.path,
              yaml_text = EXCLUDED.yaml_text,
              updated_at = EXCLUDED.updated_at
            """,
            (
                _contract_key(kind, name),
                kind,
                name,
                stored_path,
                _DELETED_MARKER,
                now,
                now,
            ),
        )
        conn.commit()
        return True
    finally:
        conn.close()


def restore_contracts(root: Path, kind: str | None = None) -> int:
    if not _enabled():
        return 0

    table = _table_name()
    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()
        if kind:
            cursor.execute(f"SELECT path, yaml_text FROM {table} WHERE kind = %s", (kind,))
        else:
            cursor.execute(f"SELECT path, yaml_text FROM {table}")
        rows = cursor.fetchall()
    finally:
        conn.close()

    count = 0
    for path, yaml_text in rows:
        target = _safe_target(root, str(path))
        text = str(yaml_text)

        if text == _DELETED_MARKER:
            target.unlink(missing_ok=True)
            continue

        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        count += 1
    return count


def contract_registry_summary(root: Path) -> dict[str, Any]:
    if not _enabled():
        return {"enabled": False, "count": 0, "items": []}

    table = _table_name()
    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(f"SELECT kind, name, path, updated_at FROM {table} ORDER BY kind, name")
        rows = cursor.fetchall()
    finally:
        conn.close()

    items = [
        {"kind": kind, "name": name, "path": path, "updatedAt": updated_at}
        for kind, name, path, updated_at in rows
    ]
    return {"enabled": True, "count": len(items), "items": items}
