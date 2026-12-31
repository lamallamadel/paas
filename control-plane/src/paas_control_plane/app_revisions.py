from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import yaml

from .contract_registry import _now, _pg_connect, _table_name, registry_enabled, create_once
from .rollout import pinned_image

KEEP = 20
COLUMNS = ("revision", "yamlText", "image", "actor", "createdAt", "restoredFrom")


@create_once
def _ensure_schema(conn: Any) -> str:
    table = f"{_table_name()}_revisions"
    cursor = conn.cursor()
    cursor.execute(
        f"""
        CREATE TABLE IF NOT EXISTS {table} (
          app_name TEXT NOT NULL,
          revision INTEGER NOT NULL,
          yaml_text TEXT NOT NULL,
          image TEXT NOT NULL,
          actor TEXT,
          created_at TEXT NOT NULL,
          restored_from INTEGER,
          PRIMARY KEY (app_name, revision)
        )
        """
    )
    conn.commit()
    return table


def _file(root: Path, app_name: str) -> Path:
    if not re.fullmatch(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?", app_name):
        raise ValueError(f"invalid app name: {app_name}")
    return root / ".paas" / "revisions" / f"{app_name}.json"


def _read(root: Path, app_name: str) -> list[dict[str, Any]]:
    """Most recent first."""
    if not registry_enabled():
        path = _file(root, app_name)
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else []

    conn = _pg_connect()
    try:
        table = _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(
            f"SELECT revision, yaml_text, image, actor, created_at, restored_from FROM {table} "
            "WHERE app_name = %s ORDER BY revision DESC",
            (app_name,),
        )
        return [dict(zip(COLUMNS, row)) for row in cursor.fetchall()]
    finally:
        conn.close()


def _add(root: Path, app_name: str, item: dict[str, Any]) -> None:
    if not registry_enabled():
        path = _file(root, app_name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps([item, *_read(root, app_name)][:KEEP], indent=2) + "\n", encoding="utf-8")
        return

    conn = _pg_connect()
    try:
        table = _ensure_schema(conn)
        cursor = conn.cursor()
        cursor.execute(
            f"INSERT INTO {table} (app_name, revision, yaml_text, image, actor, created_at, restored_from) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (app_name, *(item[column] for column in COLUMNS)),
        )
        cursor.execute(f"DELETE FROM {table} WHERE app_name = %s AND revision <= %s", (app_name, item["revision"] - KEEP))
        conn.commit()
    finally:
        conn.close()


def record_revision(
    root: Path, doc: dict[str, Any], images: dict[str, str], *, actor: str | None = None, restored_from: int | None = None
) -> None:
    """Keeps what a successful deployment ran. `images` maps each container to its running image."""
    name = str(doc["name"])
    image = pinned_image(str(doc["image"]), images.get(str(doc.get("containerName") or name)))
    yaml_text = yaml.safe_dump({**doc, "image": image}, sort_keys=False, default_flow_style=False)
    latest = next(iter(_read(root, name)), None)
    if latest and latest["yamlText"] == yaml_text:
        return
    _add(root, name, {
        "revision": latest["revision"] + 1 if latest else 1,
        "yamlText": yaml_text,
        "image": image,
        "actor": actor,
        "createdAt": _now(),
        "restoredFrom": restored_from,
    })


def get_revision(root: Path, app_name: str, revision: int) -> dict[str, Any] | None:
    return next((item for item in _read(root, app_name) if item["revision"] == revision), None)


def revision_contracts(root: Path, app_name: str) -> list[str]:
    return [item["yamlText"] for item in _read(root, app_name)]


def list_revisions_json(root: Path, app_name: str) -> dict[str, Any]:
    """Without the contracts: they may hold settings that a viewer should not read."""
    return {
        "name": app_name,
        "revisions": [{key: value for key, value in item.items() if key != "yamlText"} for item in _read(root, app_name)],
    }


def delete_revisions(root: Path, app_name: str) -> None:
    if not registry_enabled():
        _file(root, app_name).unlink(missing_ok=True)
        return
    conn = _pg_connect()
    try:
        table = _ensure_schema(conn)
        conn.cursor().execute(f"DELETE FROM {table} WHERE app_name = %s", (app_name,))
        conn.commit()
    finally:
        conn.close()
