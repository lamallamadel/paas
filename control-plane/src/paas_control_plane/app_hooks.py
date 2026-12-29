"""Deploys an app when GitHub, or another CI, calls its address with a valid signature.

An app built from Git accepts the pushes of its own repository, on the branch or tag it
follows. The other apps accept a new image, pinned by digest, of the repository they
already use. The caller chooses nothing else, and a call works once.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
import time
from pathlib import Path
from typing import Any, Mapping

import yaml

from .app_operations import announced_image_error
from .app_readonly import find_app_contract
from .auth import PLATFORM_APPS, b64encode
from .contract_registry import _now
from .hook_store import claim_call, delete_hook, get_hook, release_call, save_hook, touch_hook
from .operation_store import create_operation_json, list_operations_json

MAX_BODY = 5 * 1024 * 1024
ANNOUNCEMENT_MAX_AGE = 5 * 60
# GitHub lets people send a push again for three days. The date is in the signed body.
PUSH_MAX_AGE = 3 * 24 * 3600
KEEP_CALLS = PUSH_MAX_AGE + 24 * 3600


class HookError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


def _refused() -> HookError:
    # The same answer for an unknown app, a closed address and a wrong signature.
    return HookError(401, "invalid signature")


def _contract(root: Path, app_name: str) -> dict[str, Any]:
    return yaml.safe_load(find_app_contract(root, app_name).read_text(encoding="utf-8"))


def _git_source(doc: dict[str, Any]) -> dict[str, Any] | None:
    source = doc.get("source")
    return source if isinstance(source, dict) and source.get("type") == "git" else None


def _secret(key: bytes, app_name: str, nonce: str) -> str:
    return b64encode(hmac.new(key, f"paas-deploy-hook-v1:{app_name}:{nonce}".encode(), hashlib.sha256).digest())


def create_hook(root: Path, key: bytes, app_name: str, actor: str | None) -> dict[str, Any]:
    """Opens the address of an app, or replaces its secret. The secret is only returned here."""
    if app_name in PLATFORM_APPS:
        raise HookError(409, f"{app_name} belongs to the platform: it is not deployed by a webhook")
    _contract(root, app_name)
    nonce = secrets.token_hex(32)
    save_hook(root, app_name, {"nonce": nonce, "createdBy": actor, "createdAt": _now(), "lastCallAt": None})
    return {**hook_status_json(root, app_name), "secret": _secret(key, app_name, nonce)}


def hook_status_json(root: Path, app_name: str) -> dict[str, Any]:
    accepts = "push" if _git_source(_contract(root, app_name)) else "image"
    hook = get_hook(root, app_name)
    status = {"name": app_name, "enabled": hook is not None, "accepts": accepts}
    return {**status, **{k: v for k, v in hook.items() if k != "nonce"}} if hook else status


def _signed(secret: str, signature: str, message: bytes) -> bool:
    expected = "sha256=" + hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.encode("utf-8", "replace"))


def _repository(url: str) -> str:
    return re.sub(r"^https://github\.com/|(\.git)?/?$", "", url.strip(), flags=re.IGNORECASE).lower()


def _push(doc: dict[str, Any], body: dict[str, Any]) -> tuple[dict[str, Any] | None, str]:
    """What to deploy for a push, or why there is nothing to deploy."""
    source = _git_source(doc)
    if source is None:
        return None, "this app is not built from Git"
    if "ref" not in body or not isinstance(body.get("repository"), dict):
        return None, "not a push"
    if not str(source.get("repo", "")).lower().startswith("https://github.com/") or \
            str(body["repository"].get("full_name")).lower() != _repository(str(source["repo"])):
        return None, "another repository"
    ref = source.get("ref", "main")
    if body.get("deleted") or body["ref"] not in {f"refs/heads/{ref}", f"refs/tags/{ref}"}:
        return None, f"only {ref} is deployed"
    return {"commit": str(body.get("after") or "")[:64]}, ""


def _waiting_build(root: Path, app_name: str) -> dict[str, Any] | None:
    """A build that has not started yet will take the last commit: a second one is useless."""
    for operation in list_operations_json(root, limit=200, status="accepted")["operations"]:
        if operation.get("type") == "app.release" and operation.get("target") == {"name": app_name} \
                and "image" not in (operation.get("params") or {}):
            return operation
    return None


def receive_call(root: Path, key: bytes, app_name: str, headers: Mapping[str, str], raw: bytes) -> dict[str, Any]:
    try:
        hook, doc = get_hook(root, app_name), _contract(root, app_name)
    except (ValueError, FileNotFoundError):
        raise _refused() from None
    if hook is None:
        raise _refused()
    secret, now = _secret(key, app_name, hook["nonce"]), int(time.time())

    from_github = headers.get("x-hub-signature-256") is not None
    if from_github:
        message = raw
        if not _signed(secret, headers["x-hub-signature-256"], message):
            raise _refused()
    else:
        sent_at = headers.get("x-paas-timestamp") or ""
        message = sent_at.encode("utf-8", "replace") + b"." + raw
        if not _signed(secret, headers.get("x-paas-signature") or "", message):
            raise _refused()
        if not re.fullmatch(r"[0-9]{1,12}", sent_at) or abs(now - int(sent_at)) > ANNOUNCEMENT_MAX_AGE:
            raise HookError(401, "the timestamp is too far from the current time")

    try:
        body = json.loads(raw)
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise HookError(400, "the body must be a JSON object, sent as application/json")
    touch_hook(root, app_name, hook["nonce"], _now())

    if from_github:
        params, reason = _push(doc, body)
        if params is None:
            return {"accepted": False, "reason": reason}
        pushed_at = body["repository"].get("pushed_at")
        if type(pushed_at) is not int or now - pushed_at > PUSH_MAX_AGE:
            raise HookError(401, "this push is too old")
        pusher = body.get("pusher") if isinstance(body.get("pusher"), dict) else {}
        actor = {"sub": f"hook:{app_name}", "name": f"GitHub ({str(pusher.get('name') or '?')[:60]})"}
    else:
        error = "this app is built from Git: it follows the pushes" if _git_source(doc) \
            else announced_image_error(doc, body.get("image"))
        if error:
            raise HookError(400, error)
        params, actor = {"image": body["image"]}, {"sub": f"hook:{app_name}", "name": "CI"}

    # The delivery number of GitHub is not signed: a copy could change it. The body cannot change.
    digest = hashlib.sha256(message).hexdigest()
    if not claim_call(root, app_name, digest, KEEP_CALLS):
        raise HookError(409, "this call was already received")
    try:
        operation = (_waiting_build(root, app_name) if from_github else None) or create_operation_json(
            root, {"type": "app.release", "target": {"name": app_name}, "params": params}, actor=actor)
    except Exception:
        release_call(root, app_name, digest)
        raise
    return {"accepted": True, "operationId": operation["operationId"]}
