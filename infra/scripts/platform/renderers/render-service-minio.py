#!/usr/bin/env python3
"""Render MinIO service manifests for a project (shared or dedicated)."""
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 3:
    print("usage: render-service-minio.py <project.yaml> <output-dir>", file=sys.stderr)
    sys.exit(2)

project = yaml.safe_load(Path(sys.argv[1]).read_text())
out_dir = Path(sys.argv[2]).resolve()

minio = (project.get("services") or {}).get("minio") or {}
mode = minio.get("mode", "none")

if mode == "none":
    sys.exit(0)

project_name = project["name"]
scope = project.get("scope", "project")
ns_override = (project.get("namespace") or {}).get("name")
namespace = ns_override or (f"platform-{project_name}" if scope == "platform" else f"project-{project_name}")

if mode == "shared":
    shared = minio.get("shared", {})
    endpoint = shared.get("endpoint", "minio.platform-shared.svc:9000")
    bucket = shared.get("bucket", project_name)
    secret_name = shared.get("secretName", f"{project_name}-minio-credentials")

    configmap = {
        "apiVersion": "v1",
        "kind": "ConfigMap",
        "metadata": {
            "name": f"{project_name}-minio-config",
            "namespace": namespace,
            "labels": {
                "app.kubernetes.io/name": "minio",
                "app.kubernetes.io/part-of": project_name,
                "app.kubernetes.io/component": "object-storage",
                "platform.scope": scope,
            },
        },
        "data": {
            "MINIO_ENDPOINT": endpoint,
            "MINIO_BUCKET": bucket,
        },
    }
    (out_dir / "service-minio-config.yaml").write_text(yaml.safe_dump(configmap, sort_keys=False))
    print(f"- service-minio-config.yaml")

elif mode == "dedicated":
    dedicated = minio.get("dedicated", {})
    image = dedicated.get("image", "minio/minio:latest")
    storage = dedicated.get("storage", "10Gi")
    resources = dedicated.get("resources", {
        "requests": {"cpu": "100m", "memory": "256Mi"},
        "limits": {"cpu": "500m", "memory": "512Mi"},
    })

    labels = {
        "app.kubernetes.io/name": "minio",
        "app.kubernetes.io/part-of": project_name,
        "app.kubernetes.io/component": "object-storage",
        "app.kubernetes.io/managed-by": "kustomize",
        "platform.scope": scope,
    }

    statefulset = {
        "apiVersion": "apps/v1",
        "kind": "StatefulSet",
        "metadata": {
            "name": f"{project_name}-minio",
            "namespace": namespace,
            "labels": labels,
        },
        "spec": {
            "serviceName": f"{project_name}-minio",
            "replicas": 1,
            "selector": {"matchLabels": {"app.kubernetes.io/name": "minio", "app.kubernetes.io/part-of": project_name}},
            "template": {
                "metadata": {"labels": labels},
                "spec": {
                    "securityContext": {
                        "runAsNonRoot": True,
                        "runAsUser": 1000,
                        "fsGroup": 1000,
                        "seccompProfile": {"type": "RuntimeDefault"},
                    },
                    "containers": [{
                        "name": "minio",
                        "image": image,
                        "command": ["minio", "server", "/data", "--console-address", ":9001"],
                        "ports": [
                            {"name": "api", "containerPort": 9000},
                            {"name": "console", "containerPort": 9001},
                        ],
                        "envFrom": [{"secretRef": {"name": f"{project_name}-minio-credentials"}}],
                        "resources": resources,
                        "volumeMounts": [{"name": "data", "mountPath": "/data"}],
                        "readinessProbe": {
                            "tcpSocket": {"port": 9000},
                            "initialDelaySeconds": 10,
                            "periodSeconds": 10,
                        },
                        "livenessProbe": {
                            "tcpSocket": {"port": 9000},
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
            "name": f"{project_name}-minio",
            "namespace": namespace,
            "labels": labels,
        },
        "spec": {
            "selector": {"app.kubernetes.io/name": "minio", "app.kubernetes.io/part-of": project_name},
            "ports": [
                {"name": "api", "port": 9000, "targetPort": 9000},
                {"name": "console", "port": 9001, "targetPort": 9001},
            ],
        },
    }

    (out_dir / "service-minio-statefulset.yaml").write_text(yaml.safe_dump(statefulset, sort_keys=False))
    (out_dir / "service-minio-service.yaml").write_text(yaml.safe_dump(service, sort_keys=False))
    print(f"- service-minio-statefulset.yaml")
    print(f"- service-minio-service.yaml")
