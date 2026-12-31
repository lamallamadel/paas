from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timezone
from functools import wraps
from pathlib import Path
from typing import Any, Callable, TypeVar

import yaml

T = TypeVar("T")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _enabled() -> bool:
    backend = os.environ.get("PAAS_CONTRACT_STORE_BACKEND", "").strip().lower()
    if backend:
        return backend == "postgres"
    return os.environ.get("PAAS_OPERATION_STORE_BACKEND", "").strip().lower() == "postgres"


def registry_enabled() -> bool:
    return _enabled()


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


def create_once(ensure: Callable[[Any], T]) -> Callable[[Any], T]:
    """"IF NOT EXISTS" still fails when another session creates the same table: it is then there, so try again."""
    @wraps(ensure)
    def wrapper(conn: Any) -> T:
        for _ in range(9):
            try:
                return ensure(conn)
            except Exception as exc:
                details = exc.args[0] if exc.args else None
                if not isinstance(details, dict) or details.get("C") not in ("23505", "42P07", "42710"):
                    raise
                conn.rollback()
        return ensure(conn)
    return wrapper


@create_once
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


def _kind_suffix(kind: str) -> str:
    if kind not in {"app", "project"}:
        raise ValueError(f"unsupported contract kind: {kind}")
    return f".{kind}.yaml"


def _examples_dir(root: Path) -> Path:
    return root / "infra" / "platform-contract" / "examples"


def _contract_path(root: Path, kind: str, name: str) -> Path:
    return _examples_dir(root) / f"{name}{_kind_suffix(kind)}"


def _upsert_contract_text(
    root: Path,
    kind: str,
    name: str,
    path: Path,
    yaml_text: str,
    *,
    conn: Any | None = None,
) -> bool:
    if not _enabled():
        return False

    contract_name = name or _name_from_yaml(yaml_text, path.name.removesuffix(_kind_suffix(kind)))
    stored_path = _relative_path(root, path)
    now = _now()
    table = _table_name()

    own_conn = conn is None
    active_conn = conn or _pg_connect()
    try:
        _ensure_schema(active_conn)
        cursor = active_conn.cursor()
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
        if own_conn:
            active_conn.commit()
        return True
    finally:
        if own_conn:
            active_conn.close()


def list_contract_records(kind: str | None = None) -> list[dict[str, Any]]:
    if not _enabled():
        return []

    table = _table_name()
    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()
        if kind:
            cursor.execute(
                f"""
                SELECT kind, name, path, yaml_text, updated_at
                FROM {table}
                WHERE kind = %s
                ORDER BY name
                """,
                (kind,),
            )
        else:
            cursor.execute(
                f"""
                SELECT kind, name, path, yaml_text, updated_at
                FROM {table}
                ORDER BY kind, name
                """
            )
        rows = cursor.fetchall()
    finally:
        conn.close()

    return [
        {
            "kind": row[0],
            "name": row[1],
            "path": row[2],
            "yamlText": row[3],
            "updatedAt": row[4],
        }
        for row in rows
    ]


def get_contract_record(kind: str, name: str) -> dict[str, Any] | None:
    if not _enabled():
        return None

    table = _table_name()
    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(
            f"""
            SELECT kind, name, path, yaml_text, updated_at
            FROM {table}
            WHERE kind = %s AND name = %s
            """,
            (kind, name),
        )
        row = cursor.fetchone()
    finally:
        conn.close()

    if row is None:
        return None

    return {
        "kind": row[0],
        "name": row[1],
        "path": row[2],
        "yamlText": row[3],
        "updatedAt": row[4],
    }


def _write_file(path: Path, text: str) -> None:
    """Replaces a file in one step: other requests read these files at any time."""
    descriptor, temporary = tempfile.mkstemp(dir=path.parent, prefix=".", suffix=".tmp")
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(text)
        os.chmod(temporary, 0o644)
        os.replace(temporary, path)
    except BaseException:
        os.unlink(temporary)
        raise


def materialize_contract_record(root: Path, record: dict[str, Any]) -> Path:
    target = _safe_target(root, str(record["path"]))
    target.parent.mkdir(parents=True, exist_ok=True)
    _write_file(target, str(record["yamlText"]))
    return target


def delete_contract_record(kind: str, name: str) -> bool:
    if not _enabled():
        return False

    table = _table_name()
    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(
            f"DELETE FROM {table} WHERE kind = %s AND name = %s",
            (kind, name),
        )
        deleted = cursor.rowcount > 0
        conn.commit()
        return deleted
    finally:
        conn.close()


def seed_example_contracts(root: Path) -> dict[str, Any]:
    """
    Bootstrap/sync seed contracts into Postgres.

    Rules:
    - examples are seed inputs only
    - Postgres is the runtime source of truth
    - missing example contracts are inserted
    - existing Postgres contracts are not overwritten
    - only in dev: the examples hold dev addresses
    """
    if not _enabled() or os.environ.get("APP_ENV", "dev") != "dev":
        return {"enabled": False, "seeded": {"app": 0, "project": 0}, "skipped": {"app": 0, "project": 0}, "errors": []}

    examples = _examples_dir(root)
    seeded = {"app": 0, "project": 0}
    skipped = {"app": 0, "project": 0}
    errors: list[dict[str, str]] = []
    table = _table_name()

    conn = _pg_connect()
    try:
        _ensure_schema(conn)
        cursor = conn.cursor()

        existing: set[tuple[str, str]] = set()
        cursor.execute(f"SELECT kind, name FROM {table} WHERE kind IN (%s, %s)", ("app", "project"))
        for kind, name in cursor.fetchall():
            existing.add((str(kind), str(name)))

        for kind in ("app", "project"):
            for path in sorted(examples.glob(f"*{_kind_suffix(kind)}")):
                try:
                    yaml_text = path.read_text(encoding="utf-8")
                    name = _name_from_yaml(yaml_text, path.name.removesuffix(_kind_suffix(kind)))

                    if (kind, name) in existing:
                        skipped[kind] += 1
                        continue

                    _upsert_contract_text(root, kind, name, path, yaml_text, conn=conn)
                    existing.add((kind, name))
                    seeded[kind] += 1
                except Exception as exc:
                    errors.append({"kind": kind, "path": str(path), "error": str(exc)})

        conn.commit()
    finally:
        conn.close()

    return {"enabled": True, "seeded": seeded, "skipped": skipped, "errors": errors}


def save_contract(root: Path, kind: str, name: str, path: Path, yaml_text: str) -> bool:
    """Records a contract, then writes its file. The file is never read back: a listing may
    have just written the previous version there."""
    registered = _upsert_contract_text(root, kind, name, path, yaml_text)
    _write_file(path, yaml_text)
    return registered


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
    target.parent.mkdir(parents=True, exist_ok=True)
    _write_file(target, str(row[1]))
    return target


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
        target.parent.mkdir(parents=True, exist_ok=True)
        _write_file(target, str(yaml_text))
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
