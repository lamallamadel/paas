"""Deployment addresses of the apps, and the calls they already accepted.

Only a random number is stored: the secret is computed from it and from the key of the
control plane, so a copy of the database does not let anyone deploy.
"""
from __future__ import annotations

import json
import re
import shutil
import time
from pathlib import Path
from typing import Any

from .contract_registry import _pg_connect, _table_name, registry_enabled, create_once

COLUMNS = ("nonce", "createdBy", "createdAt", "lastCallAt")


@create_once
def _ensure_schema(conn: Any) -> tuple[str, str]:
    hooks, calls = f"{_table_name()}_hooks", f"{_table_name()}_hook_calls"
    cursor = conn.cursor()
    cursor.execute(
        f"CREATE TABLE IF NOT EXISTS {hooks} (app_name TEXT PRIMARY KEY, nonce TEXT NOT NULL, "
        "created_by TEXT, created_at TEXT NOT NULL, last_call_at TEXT)")
    cursor.execute(
        f"CREATE TABLE IF NOT EXISTS {calls} (app_name TEXT NOT NULL, digest TEXT NOT NULL, "
        "received_at BIGINT NOT NULL, PRIMARY KEY (app_name, digest))")
    conn.commit()
    return hooks, calls


def _path(root: Path, app_name: str) -> Path:
    """Folder of the accepted calls. The address itself is in the .json file next to it."""
    if not re.fullmatch(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?", app_name):
        raise ValueError(f"invalid app name: {app_name}")
    return root / ".paas" / "hooks" / app_name


def get_hook(root: Path, app_name: str) -> dict[str, Any] | None:
    path = _path(root, app_name)
    if not registry_enabled():
        file = path.with_suffix(".json")
        return json.loads(file.read_text(encoding="utf-8")) if file.exists() else None
    conn = _pg_connect()
    try:
        hooks, _ = _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(f"SELECT nonce, created_by, created_at, last_call_at FROM {hooks} WHERE app_name = %s", (app_name,))
        row = cursor.fetchone()
        return dict(zip(COLUMNS, row)) if row else None
    finally:
        conn.close()


def save_hook(root: Path, app_name: str, hook: dict[str, Any]) -> None:
    path = _path(root, app_name)
    if not registry_enabled():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.with_suffix(".json").write_text(json.dumps(hook) + "\n", encoding="utf-8")
        return
    conn = _pg_connect()
    try:
        hooks, _ = _ensure_schema(conn)
        conn.cursor().execute(
            f"INSERT INTO {hooks} (app_name, nonce, created_by, created_at, last_call_at) VALUES (%s, %s, %s, %s, %s) "
            "ON CONFLICT (app_name) DO UPDATE SET nonce = EXCLUDED.nonce, created_by = EXCLUDED.created_by, "
            "created_at = EXCLUDED.created_at, last_call_at = EXCLUDED.last_call_at",
            (app_name, *(hook.get(column) for column in COLUMNS)))
        conn.commit()
    finally:
        conn.close()


def touch_hook(root: Path, app_name: str, nonce: str, now: str) -> None:
    """Records the last call, unless the address was replaced or removed meanwhile."""
    if not registry_enabled():
        hook = get_hook(root, app_name)
        if hook and hook["nonce"] == nonce:
            save_hook(root, app_name, {**hook, "lastCallAt": now})
        return
    conn = _pg_connect()
    try:
        hooks, _ = _ensure_schema(conn)
        conn.cursor().execute(
            f"UPDATE {hooks} SET last_call_at = %s WHERE app_name = %s AND nonce = %s", (now, app_name, nonce))
        conn.commit()
    finally:
        conn.close()


def delete_hook(root: Path, app_name: str) -> None:
    path = _path(root, app_name)
    if not registry_enabled():
        path.with_suffix(".json").unlink(missing_ok=True)
        shutil.rmtree(path, ignore_errors=True)
        return
    conn = _pg_connect()
    try:
        for table in _ensure_schema(conn):
            conn.cursor().execute(f"DELETE FROM {table} WHERE app_name = %s", (app_name,))
        conn.commit()
    finally:
        conn.close()


def claim_call(root: Path, app_name: str, digest: str, keep_seconds: int) -> bool:
    """True the first time a call is seen, even when two copies arrive together."""
    path, now = _path(root, app_name), int(time.time())
    if not registry_enabled():
        path.mkdir(parents=True, exist_ok=True)
        for file in path.iterdir():
            if file.stat().st_mtime < now - keep_seconds:
                file.unlink(missing_ok=True)
        try:
            (path / digest).touch(exist_ok=False)
            return True
        except FileExistsError:
            return False
    conn = _pg_connect()
    try:
        _, calls = _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(f"DELETE FROM {calls} WHERE received_at < %s", (now - keep_seconds,))
        cursor.execute(
            f"INSERT INTO {calls} (app_name, digest, received_at) VALUES (%s, %s, %s) ON CONFLICT DO NOTHING",
            (app_name, digest, now))
        first = cursor.rowcount == 1
        conn.commit()
        return first
    finally:
        conn.close()


def release_call(root: Path, app_name: str, digest: str) -> None:
    """Forgets a call that led to nothing, so that it can be sent again."""
    if not registry_enabled():
        (_path(root, app_name) / digest).unlink(missing_ok=True)
        return
    conn = _pg_connect()
    try:
        _, calls = _ensure_schema(conn)
        conn.cursor().execute(f"DELETE FROM {calls} WHERE app_name = %s AND digest = %s", (app_name, digest))
        conn.commit()
    finally:
        conn.close()
