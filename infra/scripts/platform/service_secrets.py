#!/usr/bin/env python3
"""Create the password of a project's dedicated PostgreSQL, once, and give the project the backup storage.

Runs before the deployment: apps read the secret when they start. An existing one is
never read nor replaced, because the database keeps the password of its first start.
"""
import json
import os
import secrets
import subprocess
import sys
from pathlib import Path

import yaml


BACKUP_KEYS = ("BACKUP_S3_ENDPOINT", "BACKUP_S3_REGION", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY_ID",
               "BACKUP_S3_SECRET_ACCESS_KEY", "BACKUP_AGE_RECIPIENT")


def postgres_values(project_name: str) -> dict[str, str]:
    password = secrets.token_hex(24)
    return {
        "POSTGRES_DB": "app",
        "POSTGRES_USER": "app",
        "POSTGRES_PASSWORD": password,
        "DATABASE_URL": f"postgresql://app:{password}@{project_name}-postgres:5432/app",
    }


def _has_backup(rendered: Path) -> bool:
    return any(doc.get("kind") == "CronJob" for path in rendered.rglob("*.yaml")
               for doc in yaml.safe_load_all(path.read_text()) if isinstance(doc, dict))


def main(args: list[str]) -> int:
    if len(args) != 2:
        print("usage: service_secrets.py <project.yaml> <rendered-dir>", file=sys.stderr)
        return 2
    project = yaml.safe_load(Path(args[0]).read_text())
    database = ((project.get("services") or {}).get("postgres") or {}).get("mode") == "dedicated"
    if not database and not _has_backup(Path(args[1])):
        return 0

    name = project["name"]
    default = f"platform-{name}" if project.get("scope") == "platform" else f"project-{name}"
    namespace = (project.get("namespace") or {}).get("name") or default

    applied = subprocess.run(["kubectl", "apply", "-f", str(Path(args[1]) / "namespace.yaml")],
                             capture_output=True, text=True, check=False)
    if applied.returncode != 0:
        print(applied.stderr.strip() or "The namespace could not be created", file=sys.stderr)
        return 1

    manifest = {
        "apiVersion": "v1", "kind": "Secret", "type": "Opaque",
        "metadata": {"name": f"{name}-db-credentials", "namespace": namespace},
        "stringData": postgres_values(name),
    }
    # Through standard input: other processes can read the arguments of a command.
    if database:
        created = subprocess.run(["kubectl", "create", "-f", "-"], input=json.dumps(manifest),
                                 capture_output=True, text=True, check=False)
        if created.returncode != 0 and "(AlreadyExists)" not in created.stderr:
            print(created.stderr.strip() or "The database password could not be created", file=sys.stderr)
            return 1

    # The key only adds files, and the backups are encrypted: a project cannot read them.
    storage = {key: os.environ.get(key, "") for key in BACKUP_KEYS}
    if all(storage.values()):
        manifest["metadata"]["name"] = "paas-backup-storage"
        manifest["stringData"] = storage
        # Applied each time, so that new keys replace the old ones.
        applied = subprocess.run(["kubectl", "apply", "-f", "-"], input=json.dumps(manifest),
                                 capture_output=True, text=True, check=False)
        if applied.returncode != 0:
            print(applied.stderr.strip() or "The backup storage could not be configured", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
