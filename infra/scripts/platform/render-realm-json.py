#!/usr/bin/env python3
"""Generate a Keycloak realm JSON from a project contract's services.keycloak section.

Usage:
    render-realm-json.py <project.yaml>

Outputs the realm JSON to stdout.
"""
import json
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-realm-json.py <project.yaml>", file=sys.stderr)
    sys.exit(2)

project = yaml.safe_load(Path(sys.argv[1]).read_text())
project_name = project["name"]

kc = (project.get("services") or {}).get("keycloak") or {}
if not kc:
    sys.exit(0)

# ── Realm basics ─────────────────────────────────────────────────────
realm_cfg = kc.get("realm") or {}
realm_name = realm_cfg.get("name", project_name)
display_name = realm_cfg.get("displayName", project_name.replace("-", " ").title())

realm: dict = {
    "realm": realm_name,
    "displayName": display_name,
    "enabled": True,
}

# ── Theme ────────────────────────────────────────────────────────────
theme_cfg = kc.get("theme") or {}
login_theme = theme_cfg.get("login")
if login_theme:
    realm["loginTheme"] = login_theme

# ── Roles ────────────────────────────────────────────────────────────
roles = realm_cfg.get("roles") or []
if roles:
    realm["roles"] = {
        "realm": [{"name": r} for r in roles],
    }

# ── Bootstrap users (platform realm compatibility) ──────────────────────
if realm_name == "paas":
    realm["users"] = [
        {
            "username": "paas-admin",
            "enabled": True,
            "emailVerified": True,
            "firstName": "PaaS",
            "lastName": "Admin",
            "email": "paas-admin@local.dev",
            "credentials": [
                {
                    "type": "password",
                    "value": "__PAAS_ADMIN_PASSWORD__",
                    "temporary": False,
                }
            ],
            "realmRoles": ["platform-admin"],
        },
        {
            "username": "paas-operator",
            "enabled": True,
            "emailVerified": True,
            "firstName": "PaaS",
            "lastName": "Operator",
            "email": "paas-operator@local.dev",
            "credentials": [
                {
                    "type": "password",
                    "value": "__PAAS_OPERATOR_PASSWORD__",
                    "temporary": False,
                }
            ],
            "realmRoles": ["operator"],
        },
        {
            "username": "paas-auditor",
            "enabled": True,
            "emailVerified": True,
            "firstName": "PaaS",
            "lastName": "Auditor",
            "email": "paas-auditor@local.dev",
            "credentials": [
                {
                    "type": "password",
                    "value": "__PAAS_AUDITOR_PASSWORD__",
                    "temporary": False,
                }
            ],
            "realmRoles": ["auditor"],
        },
        {
            "username": "paas-viewer",
            "enabled": True,
            "emailVerified": True,
            "firstName": "PaaS",
            "lastName": "Viewer",
            "email": "paas-viewer@local.dev",
            "credentials": [
                {
                    "type": "password",
                    "value": "__PAAS_VIEWER_PASSWORD__",
                    "temporary": False,
                }
            ],
            "realmRoles": ["viewer"],
        },
    ]

# ── Clients ──────────────────────────────────────────────────────────
clients_cfg = kc.get("clients") or []
kc_clients = []

for c in clients_cfg:
    client_id = c["clientId"]
    client_type = c["clientType"]

    kc_client: dict = {
        "clientId": client_id,
        "name": client_id,
        "enabled": True,
        "protocol": "openid-connect",
        "fullScopeAllowed": True,
        "defaultClientScopes": ["web-origins", "roles", "profile", "email"],
        "protocolMappers": [
            {
                "name": "realm-roles",
                "protocol": "openid-connect",
                "protocolMapper": "oidc-usermodel-realm-role-mapper",
                "consentRequired": False,
                "config": {
                    "multivalued": "true",
                    "userinfo.token.claim": "true",
                    "id.token.claim": "true",
                    "access.token.claim": "true",
                    "claim.name": "realm_access.roles",
                    "jsonType.label": "String",
                },
            }
        ],
    }

    if client_type == "public":
        kc_client["publicClient"] = True
        kc_client["bearerOnly"] = False
        kc_client["standardFlowEnabled"] = True
        kc_client["directAccessGrantsEnabled"] = False
        kc_client["serviceAccountsEnabled"] = False
        kc_client["implicitFlowEnabled"] = False
    elif client_type == "confidential":
        kc_client["publicClient"] = False
        kc_client["bearerOnly"] = False
        kc_client["standardFlowEnabled"] = True
        kc_client["directAccessGrantsEnabled"] = False
        kc_client["serviceAccountsEnabled"] = False
        kc_client["implicitFlowEnabled"] = False
        # Placeholder for secret injection by provisioning job
        placeholder = f"__{client_id.upper().replace('-', '_')}_CLIENT_SECRET__"
        kc_client["secret"] = placeholder
    elif client_type == "bearer-only":
        kc_client["publicClient"] = False
        kc_client["bearerOnly"] = True
        kc_client["standardFlowEnabled"] = False
        kc_client["directAccessGrantsEnabled"] = False
        kc_client["serviceAccountsEnabled"] = False
        kc_client["implicitFlowEnabled"] = False

    redirect_uris = c.get("redirectUris") or []
    if redirect_uris:
        kc_client["redirectUris"] = redirect_uris
        # Build post-logout redirect from redirect URIs
        logout_uris = "##".join(
            uri.rstrip("*") + "*" if not uri.endswith("*") else uri
            for uri in redirect_uris
        )
        kc_client["attributes"] = {"post.logout.redirect.uris": logout_uris}

    web_origins = c.get("webOrigins") or []
    if web_origins:
        kc_client["webOrigins"] = web_origins

    kc_clients.append(kc_client)

if kc_clients:
    realm["clients"] = kc_clients

print(json.dumps(realm, indent=2))
