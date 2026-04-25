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

realm_cfg = kc.get("realm") or {}
realm_name = realm_cfg.get("name", project_name)
display_name = realm_cfg.get("displayName", project_name.replace("-", " ").title())

realm: dict = {
    "realm": realm_name,
    "displayName": display_name,
    "enabled": True,
}

theme_cfg = kc.get("theme") or {}
for src, dst in (("login", "loginTheme"), ("account", "accountTheme"), ("email", "emailTheme")):
    value = theme_cfg.get(src)
    if value:
        realm[dst] = value

roles = realm_cfg.get("roles") or []
if roles:
    realm["roles"] = {"realm": [{"name": r} for r in roles]}

if realm_name == "paas":
    realm["users"] = [
        {"username": "paas-admin", "enabled": True, "emailVerified": True, "firstName": "PaaS", "lastName": "Admin", "email": "paas-admin@local.dev", "credentials": [{"type": "password", "value": "__PAAS_ADMIN_PASSWORD__", "temporary": False}], "realmRoles": ["platform-admin"]},
        {"username": "paas-operator", "enabled": True, "emailVerified": True, "firstName": "PaaS", "lastName": "Operator", "email": "paas-operator@local.dev", "credentials": [{"type": "password", "value": "__PAAS_OPERATOR_PASSWORD__", "temporary": False}], "realmRoles": ["operator"]},
        {"username": "paas-auditor", "enabled": True, "emailVerified": True, "firstName": "PaaS", "lastName": "Auditor", "email": "paas-auditor@local.dev", "credentials": [{"type": "password", "value": "__PAAS_AUDITOR_PASSWORD__", "temporary": False}], "realmRoles": ["auditor"]},
        {"username": "paas-viewer", "enabled": True, "emailVerified": True, "firstName": "PaaS", "lastName": "Viewer", "email": "paas-viewer@local.dev", "credentials": [{"type": "password", "value": "__PAAS_VIEWER_PASSWORD__", "temporary": False}], "realmRoles": ["viewer"]},
    ]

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
        "protocolMappers": [{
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
        }],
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
        kc_client["secret"] = f"__{client_id.upper().replace('-', '_')}_CLIENT_SECRET__"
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
        logout_uris = "##".join(uri.rstrip("*") + "*" if not uri.endswith("*") else uri for uri in redirect_uris)
        kc_client.setdefault("attributes", {})["post.logout.redirect.uris"] = logout_uris

    web_origins = c.get("webOrigins") or []
    if web_origins:
        kc_client["webOrigins"] = web_origins

    # Inject client-specific themes from apps attachedServices
    for app in project.get("apps", []):
        if not isinstance(app, dict):
            continue
        auth = app.get("auth") or {}
        if auth.get("clientId") == client_id:
            for att in app.get("attachedServices") or []:
                if isinstance(att, dict) and att.get("service") == "keycloak":
                    theme_login = ((att.get("params") or {}).get("theme") or {}).get("login")
                    if theme_login:
                        kc_client.setdefault("attributes", {})["paas.theme.login"] = theme_login
                    break

    kc_clients.append(kc_client)

if kc_clients:
    realm["clients"] = kc_clients

print(json.dumps(realm, indent=2))
