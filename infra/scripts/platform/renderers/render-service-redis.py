#!/usr/bin/env python3
"""Render Redis service manifests for a project (shared or dedicated)."""
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 3:
    print("usage: render-service-redis.py <project.yaml> <output-dir>", file=sys.stderr)
    sys.exit(2)

project = yaml.safe_load(Path(sys.argv[1]).read_text())
out_dir = Path(sys.argv[2]).resolve()

redis = (project.get("services") or {}).get("redis") or {}
mode = redis.get("mode", "none")

if mode == "none":
    sys.exit(0)

project_name = project["name"]
scope = project.get("scope", "project")
ns_override = (project.get("namespace") or {}).get("name")
namespace = ns_override or (f"platform-{project_name}" if scope == "platform" else f"project-{project_name}")

if mode == "shared":
    shared = redis.get("shared", {})
    host = shared.get("host", "redis.platform-shared.svc")

    configmap = {
        "apiVersion": "v1",
        "kind": "ConfigMap",
        "metadata": {
            "name": f"{project_name}-redis-config",
            "namespace": namespace,
            "labels": {
                "app.kubernetes.io/name": "redis",
                "app.kubernetes.io/part-of": project_name,
                "app.kubernetes.io/component": "cache",
                "platform.scope": scope,
            },
        },
        "data": {
            "REDIS_HOST": host,
            "REDIS_PORT": "6379",
        },
    }
    (out_dir / "service-redis-config.yaml").write_text(yaml.safe_dump(configmap, sort_keys=False))
    print(f"- service-redis-config.yaml")

elif mode == "dedicated":
    dedicated = redis.get("dedicated", {})
    image = dedicated.get("image", "redis:7.4-alpine")
    storage = dedicated.get("storage", "2Gi")
    resources = dedicated.get("resources", {
        "requests": {"cpu": "100m", "memory": "128Mi"},
        "limits": {"cpu": "500m", "memory": "512Mi"},
    })

    labels = {
        "app.kubernetes.io/name": "redis",
        "app.kubernetes.io/part-of": project_name,
        "app.kubernetes.io/component": "cache",
        "app.kubernetes.io/managed-by": "kustomize",
        "platform.scope": scope,
    }

    statefulset = {
        "apiVersion": "apps/v1",
        "kind": "StatefulSet",
        "metadata": {
            "name": f"{project_name}-redis",
            "namespace": namespace,
            "labels": labels,
        },
        "spec": {
            "serviceName": f"{project_name}-redis",
            "replicas": 1,
            "selector": {"matchLabels": {"app.kubernetes.io/name": "redis", "app.kubernetes.io/part-of": project_name}},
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
                        "name": "redis",
                        "image": image,
                        "command": ["redis-server"],
                        "ports": [{"name": "redis", "containerPort": 6379}],
                        "resources": resources,
                        "volumeMounts": [{"name": "data", "mountPath": "/data"}],
                        "readinessProbe": {
                            "tcpSocket": {"port": 6379},
                            "initialDelaySeconds": 5,
                            "periodSeconds": 10,
                        },
                        "livenessProbe": {
                            "tcpSocket": {"port": 6379},
                            "initialDelaySeconds": 15,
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
            "name": f"{project_name}-redis",
            "namespace": namespace,
            "labels": labels,
        },
        "spec": {
            "selector": {"app.kubernetes.io/name": "redis", "app.kubernetes.io/part-of": project_name},
            "ports": [{"name": "redis", "port": 6379, "targetPort": 6379}],
        },
    }

    configmap = {
        "apiVersion": "v1",
        "kind": "ConfigMap",
        "metadata": {"name": f"{project_name}-redis-config", "namespace": namespace, "labels": labels},
        "data": {
            "REDIS_HOST": f"{project_name}-redis",
            "REDIS_PORT": "6379",
            "REDIS_URL": f"redis://{project_name}-redis:6379",
        },
    }

    (out_dir / "service-redis-config.yaml").write_text(yaml.safe_dump(configmap, sort_keys=False))
    print("- service-redis-config.yaml")
    (out_dir / "service-redis-statefulset.yaml").write_text(yaml.safe_dump(statefulset, sort_keys=False))
    (out_dir / "service-redis-service.yaml").write_text(yaml.safe_dump(service, sort_keys=False))
    print(f"- service-redis-statefulset.yaml")
    print(f"- service-redis-service.yaml")
