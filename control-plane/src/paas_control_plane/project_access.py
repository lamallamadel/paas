"""Who may see and change each project (ADR-0019).

An app belongs to the project of its namespace: this is what gives access to the secrets.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any

import yaml

from .app_readonly import find_app_contract, list_app_contracts
from .auth import PROJECT_ROLE_PERMISSIONS
from .contract_registry import _now, _pg_connect, _table_name, registry_enabled, create_once
from .project_readonly import _resolve_project_namespace, list_project_contracts

MEMBER, PERSON, SINCE, BUILD = "member", "person", "since", "build"
OWNER = "owner"
_lock = threading.Lock()
_known: dict[tuple[Path, str], str] = {}


class AccessError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


# --- Storage: {(kind, scope, id): value}

def _file(root: Path) -> Path:
    return root / ".paas" / "access.json"


def _read_file(root: Path) -> dict[tuple[str, str, str], str]:
    path = _file(root)
    rows = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    return {(kind, scope, item): value for kind, scope, item, value in rows}


def _write_file(root: Path, entries: dict[tuple[str, str, str], str]) -> None:
    path = _file(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps([[*key, value] for key, value in entries.items()], indent=1) + "\n", encoding="utf-8")


@create_once
def _ensure_schema(conn: Any) -> str:
    table = f"{_table_name()}_access"
    cursor = conn.cursor()
    cursor.execute(f"CREATE TABLE IF NOT EXISTS {table} (kind TEXT NOT NULL, scope TEXT NOT NULL, id TEXT NOT NULL, "
                   "value TEXT NOT NULL, PRIMARY KEY (kind, scope, id))")
    conn.commit()
    return table


def _select(root: Path, kind: str, scope: str | None = None, item: str | None = None) -> list[tuple[str, str, str]]:
    """The matching (scope, id, value)."""
    if not registry_enabled():
        return sorted((s, i, value) for (k, s, i), value in _read_file(root).items()
                      if k == kind and scope in (None, s) and item in (None, i))
    conn = _pg_connect()
    try:
        sql, values = f"SELECT scope, id, value FROM {_ensure_schema(conn)} WHERE kind = %s", [kind]
        for column, value in (("scope", scope), ("id", item)):
            if value is not None:
                sql, values = f"{sql} AND {column} = %s", [*values, value]
        cursor = conn.cursor()
        cursor.execute(f"{sql} ORDER BY scope, id", tuple(values))
        return [(row[0], row[1], row[2]) for row in cursor.fetchall()]
    finally:
        conn.close()


def _change(root: Path, kind: str, scope: str, item: str, value: str | None, *, keep_owner: bool = False) -> None:
    """Writes one entry, or removes it. With keep_owner, refuses to leave a project without an owner."""
    def check(members: dict[str, str]) -> None:
        if keep_owner and members.get(item) == OWNER and value != OWNER and list(members.values()).count(OWNER) == 1:
            raise AccessError(409, "a project needs an owner: name another one first")

    if not registry_enabled():
        with _lock:
            entries = _read_file(root)
            check({i: v for (k, s, i), v in entries.items() if (k, s) == (kind, scope)})
            entries.pop((kind, scope, item), None)
            if value is not None:
                entries[kind, scope, item] = value
            _write_file(root, entries)
        return
    conn = _pg_connect()
    try:
        table, cursor = _ensure_schema(conn), conn.cursor()
        if keep_owner:
            # Two owners who remove each other at the same time wait for one another here.
            cursor.execute(f"SELECT id, value FROM {table} WHERE kind = %s AND scope = %s ORDER BY id FOR UPDATE", (kind, scope))
            check({row[0]: row[1] for row in cursor.fetchall()})
        if value is None:
            cursor.execute(f"DELETE FROM {table} WHERE kind = %s AND scope = %s AND id = %s", (kind, scope, item))
        else:
            cursor.execute(f"INSERT INTO {table} (kind, scope, id, value) VALUES (%s, %s, %s, %s) "
                           "ON CONFLICT (kind, scope, id) DO UPDATE SET value = EXCLUDED.value", (kind, scope, item, value))
        conn.commit()
    finally:
        conn.close()


# --- People and members

def remember(root: Path, identity: dict[str, Any]) -> None:
    """A person can be added to a project once they have signed in."""
    login = identity.get("login")
    if not login:
        return
    person = json.dumps({"login": login.lower(), "name": identity.get("name")}, sort_keys=True)
    key = (root, identity["sub"])
    if _known.get(key) == person:
        return
    if [value for _, _, value in _select(root, PERSON, "", identity["sub"])] != [person]:
        _change(root, PERSON, "", identity["sub"], person)
    _known[key] = person


def roles_of(root: Path, user: str) -> dict[str, str]:
    """{project: role} of this person."""
    return {project: role for project, _, role in _select(root, MEMBER, item=user) if role in PROJECT_ROLE_PERMISSIONS}


def members(root: Path, project: str) -> list[dict[str, Any]]:
    people = {user: json.loads(value) for _, user, value in _select(root, PERSON, "")}
    return [{"id": user, "login": people.get(user, {}).get("login"), "name": people.get(user, {}).get("name"), "role": role}
            for _, user, role in _select(root, MEMBER, project)]


def add_member(root: Path, project: str, login: Any, role: Any) -> None:
    """Adds a person, or changes their role."""
    if not isinstance(login, str) or not login.strip() or not isinstance(role, str) or role not in PROJECT_ROLE_PERMISSIONS:
        raise AccessError(400, f"a login and a role are required: {', '.join(PROJECT_ROLE_PERMISSIONS)}")
    wanted = login.strip().lower()
    found = [user for _, user, value in _select(root, PERSON, "") if json.loads(value)["login"] == wanted]
    if len(found) != 1:
        raise AccessError(404, "no such account, or this person has never signed in")
    _change(root, MEMBER, project, found[0], role, keep_owner=True)


def remove_member(root: Path, project: str, user: Any) -> None:
    if not isinstance(user, str) or not _select(root, MEMBER, project, user):
        raise AccessError(404, "this person is not a member of the project")
    _change(root, MEMBER, project, user, None, keep_owner=True)


def project_created(root: Path, project: str, user: str | None) -> None:
    """Whoever creates a project owns it, and does not see what an older one of this name did."""
    _change(root, SINCE, "", project, _now())
    if user:
        _change(root, MEMBER, project, user, OWNER)


def project_deleted(root: Path, project: str) -> None:
    for _, user, _ in _select(root, MEMBER, project):
        _change(root, MEMBER, project, user, None)


def since(root: Path) -> dict[str, str]:
    """{project: creation date}, for the projects created since the members exist."""
    return {project: date for _, project, date in _select(root, SINCE, "")}


# --- The project of an app

def _document(path: Path) -> dict[str, Any]:
    try:
        doc = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError):
        return {}
    return doc if isinstance(doc, dict) else {}


def projects_by_namespace(root: Path) -> dict[str, str]:
    owners: dict[str, str] = {}
    for name, path in list_project_contracts(root):
        namespace = _resolve_project_namespace(_document(path))
        # Two projects in one namespace: nobody but the platform can tell whose app it is.
        owners[namespace] = "" if namespace in owners else name
    return {namespace: name for namespace, name in owners.items() if name}


def project_of_app(root: Path, app_name: str) -> str | None:
    try:
        path = find_app_contract(root, app_name)
    except (FileNotFoundError, ValueError):
        return None
    return projects_by_namespace(root).get(str(_document(path).get("namespace")))


def apps_of(root: Path, projects: set[str]) -> set[str]:
    owners = projects_by_namespace(root)
    return {name for name, path in list_app_contracts(root) if owners.get(str(_document(path).get("namespace"))) in projects}


def namespace_used(root: Path, namespace: str) -> bool:
    documents = [path for _, path in [*list_project_contracts(root), *list_app_contracts(root)]]
    return any(namespace in (doc.get("namespace"), _resolve_project_namespace(doc)) for doc in map(_document, documents))


# --- Builds: they use the GitHub and registry accounts of the platform

def _source(doc: dict[str, Any]) -> str:
    source = doc.get("source") if isinstance(doc.get("source"), dict) else {}
    return json.dumps([doc.get("namespace"), source.get("repo"), source.get("registry")])


def approve_build(root: Path, app_name: str) -> None:
    """An administrator builds this app: its source and its registry are accepted from now on."""
    try:
        doc = _document(find_app_contract(root, app_name))
    except (FileNotFoundError, ValueError):
        return
    if doc.get("source"):
        _change(root, BUILD, "", app_name, _source(doc))


def build_refusal(root: Path, app_name: str, doc: dict[str, Any]) -> str | None:
    if any(value == _source(doc) for _, _, value in _select(root, BUILD, "", app_name)):
        return None
    return ("The first build of this app must be started by an administrator: it uses the GitHub and registry "
            "accounts of the platform")
