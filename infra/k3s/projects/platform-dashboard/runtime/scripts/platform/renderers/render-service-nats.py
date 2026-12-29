#!/usr/bin/env python3
"""Render NATS service manifests for a project (shared or dedicated)."""
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 3:
    print("usage: render-service-nats.py <project.yaml> <output-dir>", file=sys.stderr)
    sys.exit(2)

project = yaml.safe_load(Path(sys.argv[1]).read_text())
out_dir = Path(sys.argv[2]).resolve()

nats = (project.get("services") or {}).get("nats") or {}
mode = nats.get("mode", "none")

if mode == "none":
    sys.exit(0)

project_name = project["name"]
scope = project.get("scope", "project")
ns_override = (project.get("namespace") or {}).get("name")
namespace = ns_override or (f"platform-{project_name}" if scope == "platform" else f"project-{project_name}")

if mode == "shared":
    shared = nats.get("shared", {})
    host = shared.get("host", "nats.platform-shared.svc")

    configmap = {
        "apiVersion": "v1",
        "kind": "ConfigMap",
        "metadata": {
            "name": f"{project_name}-nats-config",
            "namespace": namespace,
            "labels": {
                "app.kubernetes.io/name": "nats",
                "app.kubernetes.io/part-of": project_name,
                "app.kubernetes.io/component": "messaging",
                "platform.scope": scope,
            },
        },
        "data": {
            "NATS_URL": f"nats://{host}:4222",
        },
    }
    (out_dir / "service-nats-config.yaml").write_text(yaml.safe_dump(configmap, sort_keys=False))
    print(f"- service-nats-config.yaml")

elif mode == "dedicated":
    dedicated = nats.get("dedicated", {})
    image = dedicated.get("image", "nats:2-alpine")
    storage = dedicated.get("storage", "1Gi")
    resources = dedicated.get("resources", {
        "requests": {"cpu": "50m", "memory": "64Mi"},
        "limits": {"cpu": "200m", "memory": "256Mi"},
    })

    labels = {
        "app.kubernetes.io/name": "nats",
        "app.kubernetes.io/part-of": project_name,
        "app.kubernetes.io/component": "messaging",
        "app.kubernetes.io/managed-by": "kustomize",
        "platform.scope": scope,
    }

    statefulset = {
        "apiVersion": "apps/v1",
        "kind": "StatefulSet",
        "metadata": {
            "name": f"{project_name}-nats",
            "namespace": namespace,
            "labels": labels,
        },
        "spec": {
            "serviceName": f"{project_name}-nats",
            "replicas": 1,
            "selector": {"matchLabels": {"app.kubernetes.io/name": "nats", "app.kubernetes.io/part-of": project_name}},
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
                        "name": "nats",
                        "image": image,
                        "ports": [
                            {"name": "client", "containerPort": 4222},
                            {"name": "monitor", "containerPort": 8222},
                        ],
                        "resources": resources,
                        "volumeMounts": [{"name": "data", "mountPath": "/data"}],
                        "readinessProbe": {
                            "tcpSocket": {"port": 4222},
                            "initialDelaySeconds": 5,
                            "periodSeconds": 10,
                        },
                        "livenessProbe": {
                            "tcpSocket": {"port": 4222},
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
            "name": f"{project_name}-nats",
            "namespace": namespace,
            "labels": labels,
        },
        "spec": {
            "selector": {"app.kubernetes.io/name": "nats", "app.kubernetes.io/part-of": project_name},
            "ports": [
                {"name": "client", "port": 4222, "targetPort": 4222},
                {"name": "monitor", "port": 8222, "targetPort": 8222},
            ],
        },
    }

    configmap = {
        "apiVersion": "v1",
        "kind": "ConfigMap",
        "metadata": {"name": f"{project_name}-nats-config", "namespace": namespace, "labels": labels},
        "data": {
            "NATS_HOST": f"{project_name}-nats",
            "NATS_PORT": "4222",
            "NATS_URL": f"nats://{project_name}-nats:4222",
        },
    }

    (out_dir / "service-nats-config.yaml").write_text(yaml.safe_dump(configmap, sort_keys=False))
    print("- service-nats-config.yaml")
    (out_dir / "service-nats-statefulset.yaml").write_text(yaml.safe_dump(statefulset, sort_keys=False))
    (out_dir / "service-nats-service.yaml").write_text(yaml.safe_dump(service, sort_keys=False))
    print(f"- service-nats-statefulset.yaml")
    print(f"- service-nats-service.yaml")
