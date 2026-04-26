#!/usr/bin/env python3
from __future__ import annotations

import argparse
import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[3]
RENDER_REALM = REPO_ROOT / "infra/scripts/platform/render-realm-json.py"

PAAS_GOVERNED_CLIENT_ATTRS = {
    "login_theme",
    "post.logout.redirect.uris",
}

PAAS_LEGACY_OR_TEST_ATTRS = {
    "paas.theme.login",
    "paas_test",
    "paas_rest_test",
}

PAAS_USER_PASSWORD_SECRET_KEYS = {
    "paas-admin": "PAAS_ADMIN_PASSWORD",
    "paas-operator": "PAAS_OPERATOR_PASSWORD",
    "paas-auditor": "PAAS_AUDITOR_PASSWORD",
    "paas-viewer": "PAAS_VIEWER_PASSWORD",
}


def run(cmd: list[str], *, input_text: str | None = None) -> str:
    result = subprocess.run(
        cmd,
        input=input_text,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )

    if result.returncode != 0:
        raise RuntimeError(
            f"command failed ({result.returncode}): {' '.join(cmd)}\n"
            f"stdout:\n{result.stdout}\n"
            f"stderr:\n{result.stderr}"
        )

    return result.stdout


def kubectl(args: list[str]) -> str:
    return run(["kubectl", *args])


def kubectl_secret_value(namespace: str, secret: str, key: str) -> str:
    encoded = kubectl([
        "-n",
        namespace,
        "get",
        "secret",
        secret,
        "-o",
        f"jsonpath={{.data.{key}}}",
    ]).strip()

    if not encoded:
        raise RuntimeError(f"secret value missing: {namespace}/{secret}:{key}")

    return base64.b64decode(encoded).decode("utf-8")


def wait_for_http(base_url: str, timeout_seconds: int = 30) -> None:
    deadline = time.time() + timeout_seconds
    last: Exception | None = None

    while time.time() < deadline:
        try:
            urllib.request.urlopen(f"{base_url}/realms/master", timeout=2).read()
            return
        except Exception as exc:
            last = exc
            time.sleep(0.5)

    raise RuntimeError(f"Keycloak did not become reachable at {base_url}: {last}")


class KeycloakAdmin:
    def __init__(self, base_url: str, username: str, password: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.username = username
        self.password = password
        self.access_token = self._token()

    def _token(self) -> str:
        data = urllib.parse.urlencode(
            {
                "grant_type": "password",
                "client_id": "admin-cli",
                "username": self.username,
                "password": self.password,
            }
        ).encode("utf-8")

        req = urllib.request.Request(
            f"{self.base_url}/realms/master/protocol/openid-connect/token",
            data=data,
            method="POST",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))["access_token"]

    def request(
        self,
        method: str,
        path: str,
        body: Any | None = None,
        expected: tuple[int, ...] = (200, 204),
    ) -> Any:
        data = None
        headers = {"Authorization": f"Bearer {self.access_token}"}

        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"

        req = urllib.request.Request(
            f"{self.base_url}{path}",
            data=data,
            method=method,
            headers=headers,
        )

        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                raw = resp.read().decode("utf-8")
                if resp.status not in expected:
                    raise RuntimeError(f"{method} {path} -> {resp.status}: {raw}")
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", errors="replace")
            if exc.code == 404:
                raise KeyError(path) from exc
            raise RuntimeError(f"{method} {path} -> {exc.code}: {raw}") from exc

    def get_realm(self, realm: str) -> dict[str, Any] | None:
        try:
            return self.request("GET", f"/admin/realms/{urllib.parse.quote(realm)}")
        except KeyError:
            return None

    def put_realm(self, realm: str, representation: dict[str, Any]) -> None:
        self.request(
            "PUT",
            f"/admin/realms/{urllib.parse.quote(realm)}",
            representation,
            expected=(204,),
        )

    def create_realm(self, representation: dict[str, Any]) -> None:
        self.request("POST", "/admin/realms", representation, expected=(201, 204))

    def partial_import(self, realm: str, representation: dict[str, Any]) -> None:
        self.request(
            "POST",
            f"/admin/realms/{urllib.parse.quote(realm)}/partialImport",
            {
                **representation,
                "ifResourceExists": "OVERWRITE",
            },
            expected=(200,),
        )

    def get_client_by_client_id(self, realm: str, client_id: str) -> dict[str, Any] | None:
        query = urllib.parse.urlencode({"clientId": client_id})
        clients = self.request(
            "GET",
            f"/admin/realms/{urllib.parse.quote(realm)}/clients?{query}",
        )
        return clients[0] if clients else None

    def get_client(self, realm: str, internal_id: str) -> dict[str, Any]:
        return self.request(
            "GET",
            f"/admin/realms/{urllib.parse.quote(realm)}/clients/{urllib.parse.quote(internal_id)}",
        )

    def put_client(self, realm: str, internal_id: str, representation: dict[str, Any]) -> None:
        self.request(
            "PUT",
            f"/admin/realms/{urllib.parse.quote(realm)}/clients/{urllib.parse.quote(internal_id)}",
            representation,
            expected=(204,),
        )

    def get_user_by_username(self, realm: str, username: str) -> dict[str, Any] | None:
        query = urllib.parse.urlencode({"username": username, "exact": "true"})
        users = self.request(
            "GET",
            f"/admin/realms/{urllib.parse.quote(realm)}/users?{query}",
        )
        return users[0] if users else None

    def put_user(self, realm: str, user_id: str, representation: dict[str, Any]) -> None:
        self.request(
            "PUT",
            f"/admin/realms/{urllib.parse.quote(realm)}/users/{urllib.parse.quote(user_id)}",
            representation,
            expected=(204,),
        )

    def reset_user_password(self, realm: str, user_id: str, password: str) -> None:
        self.request(
            "PUT",
            f"/admin/realms/{urllib.parse.quote(realm)}/users/{urllib.parse.quote(user_id)}/reset-password",
            {
                "type": "password",
                "value": password,
                "temporary": False,
            },
            expected=(204,),
        )


def render_realm(project_path: Path) -> dict[str, Any]:
    output = run(["python3", str(RENDER_REALM), str(project_path)])
    return json.loads(output)


def sync_realm(admin: KeycloakAdmin, rendered: dict[str, Any]) -> None:
    realm = rendered["realm"]
    current = admin.get_realm(realm)

    if current is None:
        print(f"realm {realm}: create")
        admin.create_realm(rendered)
        current = admin.get_realm(realm)
        if current is None:
            raise RuntimeError(f"realm {realm}: create returned but realm not found")
    else:
        print(f"realm {realm}: update top-level fields")

    for key in (
        "displayName",
        "enabled",
        "loginTheme",
        "accountTheme",
        "emailTheme",
        "browserSecurityHeaders",
    ):
        if key in rendered:
            current[key] = rendered[key]

    admin.put_realm(realm, current)

    print(f"realm {realm}: partialImport")
    admin.partial_import(realm, rendered)

    # partialImport can overwrite some top-level values depending on Keycloak behavior.
    # Re-apply after import to make the operation deterministic.
    current = admin.get_realm(realm)
    if current is None:
        raise RuntimeError(f"realm {realm}: missing after partialImport")

    for key in (
        "displayName",
        "enabled",
        "loginTheme",
        "accountTheme",
        "emailTheme",
        "browserSecurityHeaders",
    ):
        if key in rendered:
            current[key] = rendered[key]

    admin.put_realm(realm, current)


def sync_client_attributes(admin: KeycloakAdmin, rendered: dict[str, Any]) -> None:
    realm = rendered["realm"]

    for client in rendered.get("clients") or []:
        client_id = client.get("clientId")
        if not client_id:
            continue

        rendered_attrs = client.get("attributes") or {}
        if not isinstance(rendered_attrs, dict):
            rendered_attrs = {}

        current_ref = admin.get_client_by_client_id(realm, client_id)
        if not current_ref:
            print(f"client {realm}/{client_id}: not found after import; skip")
            continue

        current = admin.get_client(realm, current_ref["id"])
        attrs = current.get("attributes")
        if not isinstance(attrs, dict):
            attrs = {}

        for key in PAAS_LEGACY_OR_TEST_ATTRS:
            attrs.pop(key, None)

        for key in PAAS_GOVERNED_CLIENT_ATTRS:
            if key in rendered_attrs:
                attrs[key] = str(rendered_attrs[key])
            elif key == "login_theme":
                attrs.pop(key, None)

        current["attributes"] = attrs

        print(f"client {realm}/{client_id}: sync attributes {sorted(k for k in attrs if k in PAAS_GOVERNED_CLIENT_ATTRS)}")
        admin.put_client(realm, current_ref["id"], current)


def sync_user_credentials(admin: KeycloakAdmin, rendered: dict[str, Any], namespace: str, secret: str) -> None:
    realm = rendered["realm"]

    if realm != "paas":
        return

    for username, secret_key in PAAS_USER_PASSWORD_SECRET_KEYS.items():
        try:
            password = kubectl_secret_value(namespace, secret, secret_key)
        except Exception:
            print(f"user {realm}/{username}: password secret {secret_key} missing; skip")
            continue

        user_ref = admin.get_user_by_username(realm, username)
        if not user_ref:
            print(f"user {realm}/{username}: not found; skip password sync")
            continue

        user = dict(user_ref)
        user["enabled"] = True
        user["emailVerified"] = True
        user["requiredActions"] = []

        admin.put_user(realm, user["id"], user)
        admin.reset_user_password(realm, user["id"], password)
        print(f"user {realm}/{username}: password synced from {secret_key}")


def verify(admin: KeycloakAdmin, rendered: dict[str, Any]) -> None:
    realm = rendered["realm"]
    current = admin.get_realm(realm)

    if not current:
        raise RuntimeError(f"realm {realm}: missing during verify")

    expected_headers = rendered.get("browserSecurityHeaders") or {}
    actual_headers = current.get("browserSecurityHeaders") or {}

    if expected_headers and actual_headers.get("contentSecurityPolicy") != expected_headers.get("contentSecurityPolicy"):
        raise RuntimeError(f"realm {realm}: CSP mismatch after sync")

    for key in ("loginTheme", "accountTheme", "emailTheme"):
        if key in rendered and current.get(key) != rendered.get(key):
            raise RuntimeError(f"realm {realm}: {key} mismatch after sync")

    for client in rendered.get("clients") or []:
        client_id = client.get("clientId")
        if not client_id:
            continue

        expected_attrs = client.get("attributes") or {}
        expected_login_theme = expected_attrs.get("login_theme")

        if not expected_login_theme:
            continue

        current_ref = admin.get_client_by_client_id(realm, client_id)
        if not current_ref:
            raise RuntimeError(f"client {realm}/{client_id}: missing during verify")

        current_client = admin.get_client(realm, current_ref["id"])
        actual_attrs = current_client.get("attributes") or {}

        if actual_attrs.get("login_theme") != expected_login_theme:
            raise RuntimeError(
                f"client {realm}/{client_id}: login_theme mismatch "
                f"expected={expected_login_theme} actual={actual_attrs.get('login_theme')}"
            )

    print(f"realm {realm}: REST verify OK")


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync rendered PaaS Keycloak realms via Admin REST")
    parser.add_argument("projects", nargs="+", help="Project contract YAML files")
    parser.add_argument("--namespace", default=os.environ.get("PAAS_AUTH_NAMESPACE", "platform-shared"))
    parser.add_argument("--service", default=os.environ.get("PAAS_AUTH_SERVICE", "auth"))
    parser.add_argument("--secret", default=os.environ.get("PAAS_AUTH_SECRET", "auth-secret"))
    parser.add_argument("--local-port", default=os.environ.get("PAAS_AUTH_LOCAL_PORT", "18080"))
    args = parser.parse_args()

    username = kubectl_secret_value(args.namespace, args.secret, "KEYCLOAK_ADMIN")
    password = kubectl_secret_value(args.namespace, args.secret, "KEYCLOAK_ADMIN_PASSWORD")

    port_forward = subprocess.Popen(
        [
            "kubectl",
            "-n",
            args.namespace,
            "port-forward",
            f"svc/{args.service}",
            f"{args.local_port}:8080",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    try:
        base_url = f"http://127.0.0.1:{args.local_port}"
        wait_for_http(base_url)
        admin = KeycloakAdmin(base_url, username, password)

        rendered_realms = [render_realm(Path(p).resolve()) for p in args.projects]

        for rendered in rendered_realms:
            sync_realm(admin, rendered)
            sync_client_attributes(admin, rendered)
            sync_user_credentials(admin, rendered, args.namespace, args.secret)
            verify(admin, rendered)

        return 0
    finally:
        port_forward.terminate()
        try:
            port_forward.wait(timeout=5)
        except subprocess.TimeoutExpired:
            port_forward.kill()


if __name__ == "__main__":
    raise SystemExit(main())
