#!/usr/bin/env python3
"""Render Postgres service manifests for a project (dedicated instance)."""
import os
import sys
import zlib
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

if mode != "dedicated":
    sys.exit(0)

project_name = project["name"]
scope = project.get("scope", "project")
ns_override = (project.get("namespace") or {}).get("name")
namespace = ns_override or (f"platform-{project_name}" if scope == "platform" else f"project-{project_name}")

if mode == "dedicated":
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

    backup_labels = {
        "app.kubernetes.io/name": "postgres-backup",
        "app.kubernetes.io/part-of": project_name,
        "app.kubernetes.io/component": "backup",
        "app.kubernetes.io/managed-by": "kustomize",
        "platform.scope": scope,
    }
    minute = zlib.crc32(project_name.encode()) % 120  # Not all the projects at the same time.
    backup = {
        "apiVersion": "batch/v1",
        "kind": "CronJob",
        "metadata": {"name": f"{project_name}-postgres-backup", "namespace": namespace, "labels": backup_labels},
        "spec": {
            "schedule": f"{minute % 60} {2 + minute // 60}-23/6 * * *",
            "timeZone": "Etc/UTC",
            "concurrencyPolicy": "Forbid",
            "startingDeadlineSeconds": 21600,
            # Its success is written in the CronJob: a finished pod would look like a stopped app.
            "successfulJobsHistoryLimit": 0,
            "failedJobsHistoryLimit": 1,
            "jobTemplate": {"spec": {
                "backoffLimit": 2,
                "activeDeadlineSeconds": 7200,
                "template": {
                    "metadata": {"labels": backup_labels},
                    "spec": {
                        "restartPolicy": "Never",
                        "automountServiceAccountToken": False,
                        "securityContext": {
                            "runAsNonRoot": True,
                            "runAsUser": 70,
                            "runAsGroup": 70,
                            "fsGroup": 70,
                            "seccompProfile": {"type": "RuntimeDefault"},
                        },
                        "containers": [{
                            "name": "backup",
                            "image": os.environ.get("PAAS_BACKUP_IMAGE") or "ghcr.io/lamallamadel/paas-backup:dev",
                            "imagePullPolicy": "IfNotPresent",
                            "env": [{"name": "BACKUP_NAME", "value": namespace},
                                    {"name": "PGHOST", "value": f"{project_name}-postgres"}],
                            "envFrom": [{"secretRef": {"name": f"{project_name}-db-credentials"}},
                                        {"secretRef": {"name": "paas-backup-storage", "optional": True}}],
                            "resources": {
                                "requests": {"cpu": "50m", "memory": "64Mi"},
                                "limits": {"cpu": "500m", "memory": "256Mi"},
                            },
                            "volumeMounts": [{"name": "tmp", "mountPath": "/tmp"}],
                            "securityContext": {
                                "allowPrivilegeEscalation": False,
                                "readOnlyRootFilesystem": True,
                                "capabilities": {"drop": ["ALL"]},
                            },
                        }],
                        "volumes": [{"name": "tmp", "emptyDir": {}}],
                    },
                },
            }},
        },
    }

    # Same limits as for object storage: HTTPS to the Internet, never to a private network.
    backup_egress = {
        "apiVersion": "networking.k8s.io/v1",
        "kind": "NetworkPolicy",
        "metadata": {"name": "allow-backup-egress", "namespace": namespace},
        "spec": {
            "podSelector": {"matchLabels": {"app.kubernetes.io/name": "postgres-backup"}},
            "policyTypes": ["Egress"],
            "egress": [{
                "to": [{"ipBlock": {"cidr": "0.0.0.0/0", "except": [
                    "10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16",
                ]}}],
                "ports": [{"protocol": "TCP", "port": 443}],
            }],
        },
    }

    (out_dir / "service-postgres-backup.yaml").write_text(yaml.safe_dump(backup, sort_keys=False))
    print("- service-postgres-backup.yaml")
    (out_dir / "networkpolicy-allow-backup-egress.yaml").write_text(yaml.safe_dump(backup_egress, sort_keys=False))
    print("- networkpolicy-allow-backup-egress.yaml")
    (out_dir / "service-postgres-config.yaml").write_text(yaml.safe_dump(configmap, sort_keys=False))
    print("- service-postgres-config.yaml")
    (out_dir / "service-postgres-statefulset.yaml").write_text(yaml.safe_dump(statefulset, sort_keys=False))
    (out_dir / "service-postgres-service.yaml").write_text(yaml.safe_dump(service, sort_keys=False))
    print(f"- service-postgres-statefulset.yaml")
    print(f"- service-postgres-service.yaml")
