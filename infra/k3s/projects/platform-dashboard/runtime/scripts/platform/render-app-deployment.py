#!/usr/bin/env python3
import hashlib
import json
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

from service_requirements import container_env, object_name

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
deployment_strategy = app.get("deploymentStrategy")
config_map = app.get("configMapName")
secret_name = app.get("secretName")
service_account = app.get("serviceAccountName")
image_pull_secret = app.get("imagePullSecretName")
pvc_mounts = app.get("pvcMounts", [])
config_map_mounts = app.get("configMapMounts", [])
extra_volumes = app.get("extraVolumes", [])
extra_volume_mounts = app.get("extraVolumeMounts", [])
scope = app.get("scope", "project")
part_of = app.get("partOf", name)
container_name = app.get("containerName", name)
command = app.get("command")
args = app.get("args")
ports = app.get("ports", [{"containerPort": port, "name": "http"}])
default_probe_port = "http"
if ports:
    first_port = ports[0]
    if isinstance(first_port, dict):
        default_probe_port = first_port.get("name") or first_port.get("containerPort", port)
resources = app.get("resources", {
    "requests": {"cpu": "100m", "memory": "128Mi"},
    "limits": {"cpu": "500m", "memory": "512Mi"},
})
readiness_probe = app.get("readinessProbe", {
    "httpGet": {"path": health, "port": default_probe_port},
    "initialDelaySeconds": 5,
    "periodSeconds": 10,
})
liveness_probe = app.get("livenessProbe", {
    "httpGet": {"path": health, "port": default_probe_port},
    "initialDelaySeconds": 20,
    "periodSeconds": 20,
})

depends_on = app.get("dependsOn", [])
exposure = app.get("exposure", "internal")

labels = {
    "app.kubernetes.io/name": name,
    "app.kubernetes.io/part-of": part_of,
    "platform.scope": scope,
}

annotations = {}
if depends_on:
    annotations["paas.dev/depends-on"] = ",".join(depends_on)
if exposure:
    annotations["paas.dev/exposure"] = exposure

if scope == "project":
    labels["app.kubernetes.io/component"] = "backend"
    labels["app.kubernetes.io/managed-by"] = "kustomize"
    labels["project.name"] = part_of
    labels["environment"] = "dev"

dep_metadata = {
    "name": name,
    "namespace": namespace,
    "labels": dict(labels),
}
if annotations:
    dep_metadata["annotations"] = annotations

deployment = {
    "apiVersion": "apps/v1",
    "kind": "Deployment",
    "metadata": dep_metadata,
    "spec": {
        "replicas": replicas,
        **({"strategy": deployment_strategy} if deployment_strategy else {}),
        "selector": {
            "matchLabels": {
                "app.kubernetes.io/name": name
            }
        },
        "template": {
            "metadata": {
                "labels": dict(labels)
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
                        "name": container_name,
                        "image": image,
                        "imagePullPolicy": "Always" if ":dev" in image else "IfNotPresent",
                        "ports": ports,
                        "securityContext": {
                            "allowPrivilegeEscalation": False,
                            "capabilities": {"drop": ["ALL"]},
                        },
                        "resources": resources,
                        "readinessProbe": readiness_probe,
                        "livenessProbe": liveness_probe,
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

# Inject envFrom for attached services
for att in app.get("attachedServices", []):
    svc_type = att["service"]
    login_theme = ((att.get("params") or {}).get("theme") or {}).get("login")
    if svc_type == "keycloak" and login_theme:
        for metadata in (deployment["metadata"], deployment["spec"]["template"]["metadata"]):
            metadata.setdefault("annotations", {})["paas.dev/keycloak-theme-login"] = login_theme
    env_from.append({"secretRef": {"name": object_name(app, svc_type, "Secret"), "optional": True}})
    if svc_type != "keycloak":
        env_from.append({"configMapRef": {"name": object_name(app, svc_type, "ConfigMap"), "optional": True}})

# Pods read their settings when they start: a change must replace them.
if app.get("configMapData"):
    checksum = hashlib.sha256(json.dumps(app["configMapData"], sort_keys=True).encode()).hexdigest()
    deployment["spec"]["template"]["metadata"].setdefault("annotations", {})["paas.dev/config-checksum"] = checksum

if env_from:
    container["envFrom"] = env_from

env = container_env(app)
if env:
    container["env"] = env

all_mounts = []
all_volumes = []

for pvc in pvc_mounts:
    vname = pvc["name"]
    mpath = pvc["mountPath"]
    all_mounts.append({"name": vname, "mountPath": mpath})
    all_volumes.append({
        "name": vname,
        "persistentVolumeClaim": {"claimName": pvc["claimName"]}
    })

for cm in config_map_mounts:
    vname = cm["name"]
    mpath = cm["mountPath"]
    mount = {"name": vname, "mountPath": mpath}
    all_mounts.append(mount)

    config_map_spec = {"name": cm["configMapName"]}
    if "items" in cm:
        config_map_spec["items"] = cm["items"]

    all_volumes.append({
        "name": vname,
        "configMap": config_map_spec
    })

for mount in extra_volume_mounts:
    all_mounts.append(mount)

for vol in extra_volumes:
    all_volumes.append(vol)

if all_mounts:
    container["volumeMounts"] = all_mounts
if all_volumes:
    spec["volumes"] = all_volumes

if command:
    container["command"] = command

if args:
    container["args"] = args

print(yaml.safe_dump(deployment, sort_keys=False))
