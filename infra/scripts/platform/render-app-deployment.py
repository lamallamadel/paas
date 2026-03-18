#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-deployment.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app_path = Path(sys.argv[1]).resolve()
app = yaml.safe_load(app_path.read_text())

name = app["name"]
namespace = app["namespace"]
image = app["image"]
port = app["port"]
health = app["healthPath"]
replicas = app.get("replicas", 1)
config_map = app.get("configMapName")
secret_name = app.get("secretName")
service_account = app.get("serviceAccountName")
image_pull_secret = app.get("imagePullSecretName")
pvc_mounts = app.get("pvcMounts", [])

deployment = {
    "apiVersion": "apps/v1",
    "kind": "Deployment",
    "metadata": {
        "name": name,
        "namespace": namespace,
        "labels": {
            "app.kubernetes.io/name": name,
            "app.kubernetes.io/part-of": name,
            "app.kubernetes.io/component": "backend",
            "app.kubernetes.io/managed-by": "platform-contract",
            "platform.scope": "project",
            "project.name": name,
            "environment": "dev",
        },
    },
    "spec": {
        "replicas": replicas,
        "selector": {
            "matchLabels": {
                "app.kubernetes.io/name": name
            }
        },
        "template": {
            "metadata": {
                "labels": {
                    "app.kubernetes.io/name": name,
                    "app.kubernetes.io/part-of": name,
                    "app.kubernetes.io/component": "backend",
                    "app.kubernetes.io/managed-by": "platform-contract",
                    "platform.scope": "project",
                    "project.name": name,
                    "environment": "dev",
                }
            },
            "spec": {
                "securityContext": {
                    "runAsNonRoot": True,
                    "runAsUser": 1001,
                    "fsGroup": 1001,
                    "seccompProfile": {"type": "RuntimeDefault"},
                },
                "containers": [
                    {
                        "name": name,
                        "image": image,
                        "imagePullPolicy": "Always" if ":dev" in image else "IfNotPresent",
                        "ports": [{"containerPort": port, "name": "http"}],
                        "securityContext": {
                            "allowPrivilegeEscalation": False,
                            "capabilities": {"drop": ["ALL"]},
                        },
                        "resources": {
                            "requests": {"cpu": "100m", "memory": "128Mi"},
                            "limits": {"cpu": "500m", "memory": "512Mi"},
                        },
                        "readinessProbe": {
                            "httpGet": {"path": health, "port": "http"},
                            "initialDelaySeconds": 5,
                            "periodSeconds": 10,
                        },
                        "livenessProbe": {
                            "httpGet": {"path": health, "port": "http"},
                            "initialDelaySeconds": 20,
                            "periodSeconds": 20,
                        },
                    }
                ],
            },
        },
    },
}

spec = deployment["spec"]["template"]["spec"]
container = spec["containers"][0]

if service_account:
    spec["serviceAccountName"] = service_account

if image_pull_secret:
    spec["imagePullSecrets"] = [{"name": image_pull_secret}]

env_from = []
if config_map:
    env_from.append({"configMapRef": {"name": config_map}})
if secret_name:
    env_from.append({"secretRef": {"name": secret_name}})
if env_from:
    container["envFrom"] = env_from

if pvc_mounts:
    container["volumeMounts"] = []
    spec["volumes"] = []
    for pvc in pvc_mounts:
        vname = pvc["name"]
        mpath = pvc["mountPath"]
        container["volumeMounts"].append({"name": vname, "mountPath": mpath})
        spec["volumes"].append({
            "name": vname,
            "persistentVolumeClaim": {"claimName": pvc["claimName"]}
        })

print(yaml.safe_dump(deployment, sort_keys=False))
