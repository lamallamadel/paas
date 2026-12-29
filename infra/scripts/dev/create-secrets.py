#!/usr/bin/env python3
"""Random secrets for the local dev cluster. Existing ones are kept.

Values only go from this process to the cluster, through standard input.
"""
import json
import secrets
import subprocess


def existing(namespace, name):
    raw = subprocess.run(["kubectl", "-n", namespace, "get", "secret", name, "--ignore-not-found", "-o", "json"],
                         check=True, capture_output=True, text=True).stdout
    return json.loads(raw)["data"] if raw.strip() else None


def create(namespace, name, values):
    manifest = {"apiVersion": "v1", "kind": "Secret", "type": "Opaque",
                "metadata": {"namespace": namespace, "name": name}, "stringData": values}
    subprocess.run(["kubectl", "create", "-f", "-"], check=True, input=json.dumps(manifest), text=True)


def main():
    generate = lambda: secrets.token_hex(24)
    issuer = "/realms/paas"
    names = [("platform-shared", "postgres-secret"), ("platform-shared", "object-storage-secret"),
             ("platform-shared", "auth-secret"), ("platform-dashboard", "paas-dashboard-postgres-secret"),
             ("platform-dashboard", "paas-dashboard-auth-secret")]
    found = [key for key in names if existing(*key) is not None]
    if len(found) == len(names):
        print("secrets already exist")
        return
    if found:
        # They share passwords: completing a partial set would break the logins.
        raise SystemExit(f"ERROR: only some secrets exist: {found}. Recreate the cluster with down.sh then up.sh.")

    database = {"POSTGRES_DB": "app", "POSTGRES_USER": "app", "POSTGRES_PASSWORD": generate()}
    client = generate()
    values = [
        database,
        {"MINIO_ROOT_USER": "paas", "MINIO_ROOT_PASSWORD": generate()},
        {"KEYCLOAK_ADMIN": "admin", "KEYCLOAK_ADMIN_PASSWORD": generate(),
         "KC_DB_USERNAME": database["POSTGRES_USER"], "KC_DB_PASSWORD": database["POSTGRES_PASSWORD"],
         "PAAS_ADMIN_PASSWORD": generate(), "PAAS_OPERATOR_PASSWORD": generate(),
         "PAAS_AUDITOR_PASSWORD": generate(), "PAAS_VIEWER_PASSWORD": generate(),
         "PAAS_DASHBOARD_CLIENT_SECRET": client},
        database,
        {"KEYCLOAK_ISSUER": f"http://auth.dev.local{issuer}",
         "KEYCLOAK_INTERNAL_ISSUER": f"http://auth.platform-shared.svc.cluster.local:8080{issuer}",
         "KEYCLOAK_CLIENT_ID": "paas-dashboard", "KEYCLOAK_CLIENT_SECRET": client,
         "NEXTAUTH_SECRET": generate()},
    ]
    for key, data in zip(names, values):
        create(*key, data)


if __name__ == "__main__":
    main()
