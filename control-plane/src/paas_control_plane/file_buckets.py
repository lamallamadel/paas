"""Buckets prepared in advance by Terraform, given to the projects (ADR-0015).

The cluster has no access to the account of the provider. Only the worker reads the keys.
A bucket belongs to one project forever: its files outlive the project.
"""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any

from .contract_registry import _now, _pg_connect, _table_name, registry_enabled, create_once
from .k8s_runtime import run_kubectl

_lock = threading.Lock()
_synced: tuple[Path, set[str]] | None = None


def pool() -> dict[str, dict[str, str]]:
    """{bucket: its keys}. Empty in the environments, and the processes, that have none."""
    path = Path(os.environ.get("PAAS_FILES_POOL_PATH") or "/etc/paas/files-pool/pool.json")
    if not path.exists():
        return {}
    try:
        return {name: {"S3_ACCESS_KEY": item["access_key_id"], "S3_SECRET_KEY": item["secret_access_key"]}
                for name, item in json.loads(path.read_text(encoding="utf-8")).items()}
    except (ValueError, KeyError, TypeError, AttributeError):
        # The content of the file must not reach the logs.
        raise ValueError("the pool of buckets cannot be read") from None


def _file(root: Path) -> Path:
    return root / ".paas" / "file-buckets.json"


def _read(root: Path) -> dict[str, dict[str, Any]]:
    path = _file(root)
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def _write(root: Path, buckets: dict[str, dict[str, Any]]) -> None:
    path = _file(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(buckets, indent=2) + "\n", encoding="utf-8")


@create_once
def _ensure_schema(conn: Any) -> str:
    table = f"{_table_name()}_file_buckets"
    cursor = conn.cursor()
    cursor.execute(f"CREATE TABLE IF NOT EXISTS {table} (bucket TEXT PRIMARY KEY, project TEXT, "
                   "assigned_at TEXT, retired_at TEXT)")
    cursor.execute(f"CREATE UNIQUE INDEX IF NOT EXISTS {table}_project_idx ON {table} (project) WHERE retired_at IS NULL")
    conn.commit()
    return table


def _query(sql: str, values: tuple[Any, ...] = (), fetch: bool = True) -> list[Any]:
    conn = _pg_connect()
    try:
        cursor = conn.cursor()
        cursor.execute(sql.replace("{table}", _ensure_schema(conn)), values)
        rows = list(cursor.fetchall()) if fetch else []
        conn.commit()
        return rows
    finally:
        conn.close()


def sync(root: Path) -> None:
    """Notes which buckets exist, for the processes that cannot read the pool."""
    global _synced
    names = set(pool())
    if _synced == (root, names) or (not names and _synced is None):
        return
    if registry_enabled():
        for name in sorted(names):
            _query("INSERT INTO {table} (bucket) VALUES (%s) ON CONFLICT (bucket) DO NOTHING", (name,), fetch=False)
        for (name,) in _query("SELECT bucket FROM {table} WHERE project IS NULL"):
            if name not in names:
                _query("DELETE FROM {table} WHERE bucket = %s AND project IS NULL", (name,), fetch=False)
    else:
        with _lock:
            known = _read(root)
            _write(root, {**{name: {} for name in sorted(names)},
                          **{name: item for name, item in known.items() if item.get("project")}})
    _synced = (root, names)


def bucket_of(root: Path, project: str) -> str | None:
    if registry_enabled():
        rows = _query("SELECT bucket FROM {table} WHERE project = %s AND retired_at IS NULL", (project,))
        return rows[0][0] if rows else None
    return next((name for name, item in _read(root).items() if item.get("project") == project and not item.get("retiredAt")), None)


def assign(root: Path, project: str) -> str | None:
    """The bucket of the project: the one it already had, or a free one. None when all are used."""
    sync(root)
    current = bucket_of(root, project)
    if current:
        return current
    if registry_enabled():
        rows = _query(
            "UPDATE {table} SET project = %s, assigned_at = %s WHERE bucket = (SELECT bucket FROM {table} "
            "WHERE project IS NULL ORDER BY bucket LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING bucket",
            (project, _now()),
        )
        return rows[0][0] if rows else None
    with _lock:
        buckets = _read(root)
        free = next((name for name in sorted(buckets) if not buckets[name].get("project")), None)
        if free:
            buckets[free] = {"project": project, "assignedAt": _now()}
            _write(root, buckets)
        return free


def retire(root: Path, project: str) -> None:
    """The project is deleted. Another one may take its name, not its files."""
    if registry_enabled():
        _query("UPDATE {table} SET retired_at = %s WHERE project = %s AND retired_at IS NULL", (_now(), project), fetch=False)
        return
    with _lock:
        buckets = _read(root)
        used = [item for item in buckets.values() if item.get("project") == project and not item.get("retiredAt")]
        for item in used:
            item["retiredAt"] = _now()
        if used:
            _write(root, buckets)


def free_count(root: Path) -> int | None:
    """None when the environment has no pool."""
    if registry_enabled():
        total, free = _query("SELECT COUNT(*), COUNT(*) FILTER (WHERE project IS NULL) FROM {table}")[0]
        return int(free) if total else None
    buckets = _read(root)
    return sum(not item.get("project") for item in buckets.values()) if buckets else None


def provide(root: Path, project: dict[str, Any], namespace: str, rendered: Path) -> str | None:
    """Gives the project the keys of its bucket. Returns what is wrong."""
    service = (project.get("services") or {}).get("s3") or {}
    bucket = str((service.get("shared") or {}).get("bucket") or "")
    if service.get("mode") != "shared":
        return None
    keys = pool()
    own = bucket_of(root, str(project["name"])) if keys else None
    if bucket not in keys and bucket != own:
        return None  # Made by hand, with its own secret.
    if bucket != own:
        return f"The bucket {bucket} does not belong to this project"
    if bucket not in keys:
        return f"The keys of the bucket {bucket} are no longer in the pool"

    code, _, stderr = run_kubectl(root, ["apply", "-f", str(rendered / "namespace.yaml")])
    if code != 0:
        return stderr.strip() or "The namespace could not be created"
    manifest = {
        "apiVersion": "v1", "kind": "Secret", "type": "Opaque",
        "metadata": {"name": f"{project['name']}-s3-credentials", "namespace": namespace},
        "stringData": keys[bucket],
    }
    # Through standard input: other processes can read the arguments of a command.
    # Created once: replacing it would need the right to change every secret of the cluster.
    code, _, stderr = run_kubectl(root, ["create", "-f", "-"], stdin=json.dumps(manifest))
    return None if code == 0 or "(AlreadyExists)" in stderr else "The cluster refused the keys of the bucket"
