#!/usr/bin/env python3
"""Render Postgres service manifests for a project (shared or dedicated)."""
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 3:
    print("usage: render-service-postgres.py <project.yaml> <output-dir>", file=sys.stderr)
    sys.exit(2)

project = yaml.safe_load(Path(sys.argv[1]).read_text())
out_dir = Path(sys.argv[2]).resolve()

pg = (project.get("services") or {}).get("postgres") or {}
mode = pg.get("mode", "none")

if mode == "none":
    sys.exit(0)

project_name = project["name"]
scope = project.get("scope", "project")
ns_override = (project.get("namespace") or {}).get("name")
namespace = ns_override or (f"platform-{project_name}" if scope == "platform" else f"project-{project_name}")

if mode == "shared":
    shared = pg.get("shared", {})
    host = shared.get("host", "postgres.platform-shared.svc")
    database = shared.get("database", project_name)
    secret_name = shared.get("secretName", f"{project_name}-db-credentials")

    configmap = {
        "apiVersion": "v1",
        "kind": "ConfigMap",
        "metadata": {
            "name": f"{project_name}-postgres-config",
            "namespace": namespace,
            "labels": {
                "app.kubernetes.io/name": "postgres",
                "app.kubernetes.io/part-of": project_name,
                "app.kubernetes.io/component": "database",
                "platform.scope": scope,
            },
        },
        "data": {
            "POSTGRES_HOST": host,
            "POSTGRES_DB": database,
        },
    }
    (out_dir / "service-postgres-config.yaml").write_text(yaml.safe_dump(configmap, sort_keys=False))
    print(f"- service-postgres-config.yaml")

elif mode == "dedicated":
    dedicated = pg.get("dedicated", {})
    image = dedicated.get("image", "postgres:16-alpine")
    storage = dedicated.get("storage", "5Gi")
    resources = dedicated.get("resources", {
        "requests": {"cpu": "100m", "memory": "256Mi"},
        "limits": {"cpu": "500m", "memory": "512Mi"},
    })

    labels = {
        "app.kubernetes.io/name": "postgres",
        "app.kubernetes.io/part-of": project_name,
        "app.kubernetes.io/component": "database",
        "app.kubernetes.io/managed-by": "kustomize",
        "platform.scope": scope,
    }

    statefulset = {
        "apiVersion": "apps/v1",
        "kind": "StatefulSet",
        "metadata": {
            "name": f"{project_name}-postgres",
            "namespace": namespace,
            "labels": labels,
        },
        "spec": {
            "serviceName": f"{project_name}-postgres",
            "replicas": 1,
            "selector": {"matchLabels": {"app.kubernetes.io/name": "postgres", "app.kubernetes.io/part-of": project_name}},
            "template": {
                "metadata": {"labels": labels},
                "spec": {
                    "securityContext": {
                        "runAsNonRoot": True,
                        "runAsUser": 999,
                        "fsGroup": 999,
                        "seccompProfile": {"type": "RuntimeDefault"},
                    },
                    "containers": [{
                        "name": "postgres",
                        "image": image,
                        "ports": [{"name": "postgres", "containerPort": 5432}],
                        "envFrom": [{"secretRef": {"name": f"{project_name}-db-credentials"}}],
                        # initdb refuses the root of a volume, which it does not own.
                        "env": [{"name": "PGDATA", "value": "/var/lib/postgresql/data/pgdata"}],
                        "resources": resources,
                        "volumeMounts": [{"name": "data", "mountPath": "/var/lib/postgresql/data"}],
                        "readinessProbe": {
                            "tcpSocket": {"port": 5432},
                            "initialDelaySeconds": 10,
                            "periodSeconds": 10,
                        },
                        "livenessProbe": {
                            "tcpSocket": {"port": 5432},
                            "initialDelaySeconds": 30,
                            "periodSeconds": 20,
                        },
                        "securityContext": {
                            "allowPrivilegeEscalation": False,
                            "capabilities": {"drop": ["ALL"]},
                        },
                    }],
                },
            },
            "volumeClaimTemplates": [{
                "metadata": {"name": "data"},
                "spec": {
                    "accessModes": ["ReadWriteOnce"],
                    "resources": {"requests": {"storage": storage}},
                },
            }],
        },
    }

    service = {
        "apiVersion": "v1",
        "kind": "Service",
        "metadata": {
            "name": f"{project_name}-postgres",
            "namespace": namespace,
            "labels": labels,
        },
        "spec": {
            "selector": {"app.kubernetes.io/name": "postgres", "app.kubernetes.io/part-of": project_name},
            "ports": [{"name": "postgres", "port": 5432, "targetPort": 5432}],
        },
    }

    configmap = {
        "apiVersion": "v1",
        "kind": "ConfigMap",
        "metadata": {"name": f"{project_name}-postgres-config", "namespace": namespace, "labels": labels},
        "data": {"POSTGRES_HOST": f"{project_name}-postgres", "POSTGRES_PORT": "5432"},
    }

    (out_dir / "service-postgres-config.yaml").write_text(yaml.safe_dump(configmap, sort_keys=False))
    print("- service-postgres-config.yaml")
    (out_dir / "service-postgres-statefulset.yaml").write_text(yaml.safe_dump(statefulset, sort_keys=False))
    (out_dir / "service-postgres-service.yaml").write_text(yaml.safe_dump(service, sort_keys=False))
    print(f"- service-postgres-statefulset.yaml")
    print(f"- service-postgres-service.yaml")
