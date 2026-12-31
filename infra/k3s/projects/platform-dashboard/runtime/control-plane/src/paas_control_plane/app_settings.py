"""Image, variables, instances and address of an app, changed from the dashboard.

Only the contract changes: a deployment applies it, and a rollback undoes it."""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import yaml

from .app_contract import _app_using_host
from .app_readonly import find_app_contract
from .app_secrets import VARIABLE, contract_error
from .embedded_apps import save_app_contract

FIELDS = ("image", "replicas", "host", "variables")
IMAGE = re.compile(r"[a-z0-9][A-Za-z0-9._:/@-]{0,499}")
MAX_REPLICAS = 10
MAX_VALUE = 32 * 1024


class SettingsError(Exception):
    """The code lets the dashboard explain the refusal in its own words."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _image(doc: dict[str, Any], value: Any) -> dict[str, Any]:
    if not isinstance(value, str) or not IMAGE.fullmatch(value):
        raise SettingsError("invalid", "image: a complete image name is required")
    if value != doc.get("image") and (doc.get("source") or {}).get("type") == "git":
        raise SettingsError("built", "image: it is built from the repository of the app")
    return {**doc, "image": value}


def _replicas(doc: dict[str, Any], value: Any) -> dict[str, Any]:
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= MAX_REPLICAS:
        raise SettingsError("invalid", f"replicas: a whole number from 1 to {MAX_REPLICAS} is required")
    if value > 1 and doc.get("pvcMounts"):
        raise SettingsError("volume", "replicas: an app with a volume has one instance, two would damage its files")
    return doc if value == doc.get("replicas", 1) else {**doc, "replicas": value}


def _host(root: Path, doc: dict[str, Any], value: Any) -> dict[str, Any]:
    if not isinstance(value, str) or not value:
        raise SettingsError("invalid", "host: an address is required")
    ingress = doc.get("ingress")
    if not isinstance(ingress, dict):
        # Its project would also have to open the network to it.
        raise SettingsError("internal", "host: this app has no public address")
    if value == ingress.get("host"):
        return doc
    other = _app_using_host(root, value, str(doc["name"]))
    if other:
        # Not its name: the person may have no access to it.
        raise SettingsError("host-used", "host: this address is already used by another app")
    return {**doc, "ingress": {**ingress, "host": value}}


def _variables(doc: dict[str, Any], changes: Any) -> dict[str, Any]:
    if not isinstance(changes, dict):
        raise SettingsError("invalid", "variables: an object is required")
    env = list(doc.get("env") or [])
    for name, value in changes.items():
        if not VARIABLE.fullmatch(name):
            raise SettingsError("variable", "variables: letters, digits and _ only, without a digit first")
        if value is not None and (not isinstance(value, str) or "\0" in value or len(value.encode()) > MAX_VALUE):
            raise SettingsError("variable", f"variables: a text of at most {MAX_VALUE // 1024} KiB is required")
        index = next((i for i, item in enumerate(env) if item.get("name") == name), None)
        if index is not None and "valueFrom" in env[index]:
            raise SettingsError("secret", "variables: this one is a secret")
        if value is None:
            if index is None:
                raise SettingsError("variable", "variables: this app has no such variable")
            del env[index]
        elif index is None:
            env.append({"name": name, "value": value})
        else:
            env[index] = {"name": name, "value": value}
    if env == (doc.get("env") or []):
        return doc
    updated = {key: item for key, item in doc.items() if key != "env"}
    return {**updated, "env": env} if env else updated


def change_settings(root: Path, app_name: str, changes: dict[str, Any]) -> dict[str, Any]:
    path = find_app_contract(root, app_name)
    if not changes or set(changes) - set(FIELDS):
        raise SettingsError("invalid", f"only {', '.join(FIELDS)} can be changed")
    doc = yaml.safe_load(path.read_text(encoding="utf-8"))
    apply = {"image": _image, "replicas": _replicas, "variables": _variables,
             "host": lambda current, value: _host(root, current, value)}
    changed, updated = [], doc
    for field in FIELDS:
        if field in changes:
            before, updated = updated, apply[field](updated, changes[field])
            if updated != before:
                changed.append(field)
    if changed:
        error = contract_error(root, updated)
        if error:
            raise SettingsError("invalid", error)
        save_app_contract(root, str(doc["name"]), path,
                          yaml.safe_dump(updated, sort_keys=False, default_flow_style=False, allow_unicode=True))
    return {"name": app_name, "changed": changed}
