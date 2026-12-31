"""Authentication and authorization for the control-plane HTTP API.

The dashboard authenticates people (Keycloak) and signs a short-lived HS256
token per call. The control plane verifies it and applies permissions itself.
The key is derived from NEXTAUTH_SECRET, already mounted in both workloads.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import importlib.util
import json
import time
from pathlib import Path
from typing import Any

ISSUER = "paas-dashboard"
AUDIENCE = "paas-control-plane"
KEY_CONTEXT = b"paas-control-plane-auth-v1"
DEFAULT_TTL_SECONDS = 60
MAX_TTL_SECONDS = 300
CLOCK_SKEW_SECONDS = 30
ADMIN_ROLE = "platform-admin"

# Keep in sync with dashboard/src/lib/permissions.ts (checked by tests/test_auth.py).
_READER = {"apps:read", "projects:read", "operations:read"}
_DEVELOPER = _READER | {
    "apps:diagnose", "apps:create", "apps:deploy", "apps:restart", "projects:deploy", "services:manage",
}
_OWNER = _DEVELOPER | {"apps:delete", "projects:delete", "members:manage", "audit:read"}
# What a member may do in their project.
PROJECT_ROLE_PERMISSIONS = {"reader": _READER, "developer": _DEVELOPER, "owner": _OWNER}
# What an account may do everywhere. Without a project, an operator or a viewer sees nothing.
ROLE_PERMISSIONS = {
    ADMIN_ROLE: _OWNER | {"projects:create", "platform:read", "platform:restart"},
    "operator": {"projects:create"},
    "auditor": _READER | {"apps:diagnose", "audit:read", "platform:read"},
    "viewer": set(),
}

OPERATION_PERMISSIONS = {
    "platform.restart": "platform:restart",
    "app.build": "apps:deploy",
    "app.deploy": "apps:deploy",
    "app.refresh": "apps:deploy",
    "app.release": "apps:deploy",
    "app.rollback": "apps:deploy",
    "app.restart": "apps:restart",
    "app.delete": "apps:delete",
    "project.create": "projects:create",
    "project.deploy": "projects:deploy",
    "project.delete": "projects:delete",
    "project.service.add": "services:manage",
    "project.service.remove": "services:manage",
    "project.service.attach": "services:manage",
    "project.service.detach": "services:manage",
    "project.app.addRef": "apps:create",
}


class AuthError(Exception):
    """The request carries no valid token."""


def _platform_names() -> tuple[set[str], set[str]]:
    path = Path(__file__).resolve().parents[3] / "infra/scripts/platform/contract_guardrails.py"
    spec = importlib.util.spec_from_file_location("contract_guardrails", path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return set(module.PLATFORM_APPS), set(module.PLATFORM_PROJECTS)


PLATFORM_APPS, PLATFORM_PROJECTS = _platform_names()


def b64encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64decode(data: str) -> bytes:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))


def derive_key(secret: str) -> bytes:
    return hmac.new(secret.encode("utf-8"), KEY_CONTEXT, hashlib.sha256).digest()


def _sign(key: bytes, signing_input: str) -> str:
    return b64encode(hmac.new(key, signing_input.encode("ascii"), hashlib.sha256).digest())


def issue_token(
    key: bytes, *, sub: str, name: str | None, roles: list[str], login: str | None = None,
    ttl: int = DEFAULT_TTL_SECONDS, now: int | None = None,
) -> str:
    issued_at = int(time.time()) if now is None else now
    claims = {
        "iss": ISSUER, "aud": AUDIENCE, "sub": sub, "name": name, "login": login,
        "roles": roles, "iat": issued_at, "exp": issued_at + ttl,
    }
    signing_input = ".".join(
        b64encode(json.dumps(part).encode("utf-8")) for part in ({"alg": "HS256", "typ": "JWT"}, claims))
    return f"{signing_input}.{_sign(key, signing_input)}"


def verify_token(key: bytes, authorization: str | None) -> dict[str, Any]:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise AuthError("missing bearer token")
    signing_input, _, signature = token.strip().rpartition(".")
    try:
        if not hmac.compare_digest(_sign(key, signing_input), signature):
            raise AuthError("invalid token signature")
        head, payload = (json.loads(_b64decode(part)) for part in signing_input.split("."))
        issued_at, expires_at = int(payload["iat"]), int(payload["exp"])
        subject, roles = payload["sub"], payload["roles"]
        valid = (head["alg"] == "HS256" and payload["iss"] == ISSUER and payload["aud"] == AUDIENCE
                 and isinstance(subject, str) and subject and isinstance(roles, list))
    except (KeyError, TypeError, ValueError) as exc:
        raise AuthError("malformed token") from exc

    now = time.time()
    if not valid or expires_at - issued_at > MAX_TTL_SECONDS:
        raise AuthError("invalid token claims")
    if expires_at <= now or issued_at > now + CLOCK_SKEW_SECONDS:
        raise AuthError("token expired or not yet valid")
    name, login = payload.get("name"), payload.get("login")
    return {
        "sub": subject,
        "name": name if isinstance(name, str) else None,
        "login": login if isinstance(login, str) else None,
        "roles": [role for role in roles if isinstance(role, str) and role in ROLE_PERMISSIONS],
    }


def has_permission(identity: dict[str, Any], permission: str) -> bool:
    return any(permission in ROLE_PERMISSIONS[role] for role in identity["roles"])


def is_admin(identity: dict[str, Any]) -> bool:
    return ADMIN_ROLE in identity["roles"]
