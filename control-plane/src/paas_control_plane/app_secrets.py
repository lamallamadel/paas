"""Secrets of the apps, typed in the dashboard.

They live in one Secret per namespace, the only one of the projects that the platform can change.
Each value has its own key, <app>.<variable>.<date>, and the contract says which one is used:
a new value is a new version of the app, that a deployment applies and a rollback undoes.
The values are never sent back, logged, or stored anywhere else."""
from __future__ import annotations

import base64
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable

import yaml

from . import app_revisions
from .app_readonly import find_app_contract
from .contract_validation import validate_contract_yaml
from .embedded_apps import save_app_contract
from .k8s_runtime import run_kubectl

STORE = "paas-app-secrets"
VARIABLE = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,127}")
MAX_BYTES = 64 * 1024
DATE = "%Y%m%d%H%M%S%f"
KEYS_TEMPLATE = "go-template={{range $key, $_ := .data}}{{$key}} {{end}}"


class SecretError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


def contract_error(root: Path, doc: dict[str, Any]) -> str | None:
    result = validate_contract_yaml(yaml.safe_dump(doc, sort_keys=False, allow_unicode=True), "app", root)
    return None if result.valid else result.output or "; ".join(result.errors)


def _load(root: Path, app_name: str) -> tuple[Path, dict[str, Any]]:
    path = find_app_contract(root, app_name)
    return path, yaml.safe_load(path.read_text(encoding="utf-8"))


def _references(doc: Any) -> dict[str, str]:
    """{variable: key} of the values kept in the store."""
    found = {}
    for item in (doc or {}).get("env") or []:
        reference = (item.get("valueFrom") or {}).get("secretKeyRef") or {}
        if reference.get("name") == STORE:
            found[item["name"]] = reference["key"]
    return found


def _patch(root: Path, namespace: str, data: dict[str, str | None]) -> tuple[int, str]:
    # Through the standard input: arguments can be read by the other processes.
    code, _, stderr = run_kubectl(
        root, ["-n", namespace, "patch", "secret", STORE, "--type=merge", "--patch-file=/dev/stdin", "-o", "name"],
        stdin=json.dumps({"data": data}))
    return code, stderr


def _write(root: Path, namespace: str, key: str, value: str) -> None:
    store = {"apiVersion": "v1", "kind": "Secret", "type": "Opaque", "metadata": {
        "name": STORE, "namespace": namespace, "labels": {"app.kubernetes.io/managed-by": "paas"}}}
    code, _, stderr = run_kubectl(root, ["-n", namespace, "create", "-f", "-", "-o", "name"], stdin=json.dumps(store))
    if code != 0 and "(NotFound)" in stderr:
        raise SecretError(409, "deploy the project once before adding a secret: its space does not exist yet")
    if code != 0 and "(AlreadyExists)" not in stderr:
        raise SecretError(502, "the cluster refused the secret")
    # The answer of the cluster may quote the value: it is not repeated.
    if _patch(root, namespace, {key: base64.b64encode(value.encode()).decode()})[0] != 0:
        raise SecretError(502, "the cluster refused the secret")


def _save(root: Path, app_name: str, path: Path, doc: dict[str, Any], env: list[dict[str, Any]]) -> dict[str, Any]:
    updated = {key: value for key, value in doc.items() if key != "env"}
    if env:
        updated["env"] = env
    save_app_contract(root, str(doc["name"]), path,
                      yaml.safe_dump(updated, sort_keys=False, default_flow_style=False, allow_unicode=True))
    return {"name": app_name, "secrets": sorted(_references(updated))}


def set_secret(root: Path, app_name: str, variable: Any, value: Any) -> dict[str, Any]:
    if not isinstance(variable, str) or not VARIABLE.fullmatch(variable):
        raise SecretError(400, "variable: letters, digits and _ only, without a digit first")
    if not isinstance(value, str) or not value or "\0" in value or len(value.encode()) > MAX_BYTES:
        raise SecretError(400, f"value: a text of 1 to {MAX_BYTES // 1024} KiB is required")
    path, doc = _load(root, app_name)
    key = f"{doc['name']}.{variable}.{datetime.now(timezone.utc).strftime(DATE)}"
    env = [item for item in doc.get("env") or [] if item.get("name") != variable]
    env.append({"name": variable, "valueFrom": {"secretKeyRef": {"name": STORE, "key": key}}})
    error = contract_error(root, {**doc, "env": env})
    if error:
        raise SecretError(400, error)
    _write(root, str(doc["namespace"]), key, value)
    return _save(root, app_name, path, doc, env)


def remove_secret(root: Path, app_name: str, variable: Any) -> dict[str, Any]:
    """The running pods need the value until the next deployment, which erases it."""
    path, doc = _load(root, app_name)
    if variable not in _references(doc):
        raise SecretError(404, "this app has no such secret")
    return _save(root, app_name, path, doc, [item for item in doc["env"] if item.get("name") != variable])


def _erase(root: Path, namespace: str, keep: Iterable[str], candidates: Any) -> None:
    code, stdout, stderr = run_kubectl(root, ["-n", namespace, "get", "secret", STORE, "-o", KEYS_TEMPLATE])
    if code != 0:
        if "(NotFound)" in stderr:
            return
        raise RuntimeError("the old secrets could not be listed")
    unused = {key: None for key in stdout.split() if candidates(key) and key not in keep}
    if unused and _patch(root, namespace, unused)[0] != 0:
        raise RuntimeError("the old secrets could not be erased")


def forget_unused(root: Path, app_name: str) -> None:
    """After a deployment: keeps the values in use, and the ones that a rollback may need.
    A variable that is no longer a secret loses all its values."""
    _, doc = _load(root, app_name)
    current = _references(doc)
    keep = set(current.values())
    for text in app_revisions.revision_contracts(root, str(doc["name"])):
        keep |= {key for variable, key in _references(yaml.safe_load(text)).items() if variable in current}
    # A value is written just before the contract that uses it.
    recent = (datetime.now(timezone.utc) - timedelta(hours=1)).strftime(DATE)
    _erase(root, str(doc["namespace"]), keep,
           lambda key: key.startswith(f"{doc['name']}.") and key.rpartition(".")[2] < recent)


def forget_app(root: Path, app_name: str, namespace: str) -> None:
    _erase(root, namespace, (), lambda key: key.startswith(f"{app_name}."))
