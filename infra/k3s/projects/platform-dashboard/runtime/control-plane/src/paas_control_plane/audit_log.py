"""Who tried to change what. Operations keep their own history; this also covers the
changes that are not operations, and the refusals. Never the content of a request."""
from __future__ import annotations

import json
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from .contract_registry import _now, _pg_connect, _table_name, registry_enabled, create_once

KEEP_DAYS = 365
MAX_LIMIT = 200
SEARCHED = 5000  # entries read to find those of a person
_lock = threading.Lock()


def _oldest() -> str:
    return (datetime.now(timezone.utc) - timedelta(days=KEEP_DAYS)).isoformat()


def _file(root: Path) -> Path:
    return root / ".paas" / "audit.jsonl"


def _read_file(root: Path) -> list[dict[str, Any]]:
    path = _file(root)
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()] if path.exists() else []


@create_once
def _ensure_schema(conn: Any) -> str:
    table = f"{_table_name()}_audit"
    cursor = conn.cursor()
    cursor.execute(f"CREATE TABLE IF NOT EXISTS {table} (id BIGSERIAL PRIMARY KEY, at TEXT NOT NULL, entry TEXT NOT NULL)")
    cursor.execute(f"CREATE INDEX IF NOT EXISTS {table}_at_idx ON {table} (at)")
    conn.commit()
    return table


def _write(root: Path, entry: dict[str, Any]) -> None:
    if not registry_enabled():
        with _lock:
            kept = [item for item in _read_file(root) if item["at"] >= _oldest()]
            path = _file(root)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("".join(json.dumps(item) + "\n" for item in [*kept, entry]), encoding="utf-8")
        return
    conn = _pg_connect()
    try:
        table = _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(f"INSERT INTO {table} (at, entry) VALUES (%s, %s)", (entry["at"], json.dumps(entry)))
        cursor.execute(f"DELETE FROM {table} WHERE at < %s", (_oldest(),))
        conn.commit()
    finally:
        conn.close()


def record(root: Path, entry: dict[str, Any], now: str | None = None) -> None:
    _write(root, {"at": now or _now(), **entry})


def recent(root: Path, limit: int, visible: Callable[[dict[str, Any]], bool] | None = None) -> list[dict[str, Any]]:
    """Most recent first."""
    if not registry_enabled():
        return [entry for entry in _read_file(root)[::-1] if visible is None or visible(entry)][:limit]
    conn = _pg_connect()
    try:
        table = _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(f"SELECT entry FROM {table} ORDER BY id DESC LIMIT %s", (SEARCHED if visible else limit,))
        entries = [json.loads(row[0]) for row in cursor.fetchall()]
        return [entry for entry in entries if visible is None or visible(entry)][:limit]
    finally:
        conn.close()
