#!/usr/bin/env python3
"""Save the volumes of a project's app every six hours, unless they say backup: false."""
import os
import sys
import zlib
from pathlib import Path

import yaml

app = yaml.safe_load(Path(sys.argv[1]).read_text())
name, namespace = app["name"], app["namespace"]
claims = sorted({pvc["claimName"] for pvc in app.get("pvcMounts") or [] if pvc.get("backup", True)})
if not claims or app.get("scope", "project") != "project":
    print("# no volume to save")
    sys.exit(0)

number = zlib.crc32(f"{namespace}/{name}".encode())
job = f"{name}-files-backup"
if len(job) > 52:  # The limit of Kubernetes for a CronJob.
    job = f"{name[:30].rstrip('-')}-{number:08x}-files-backup"
labels = {
    "app.kubernetes.io/name": job,
    "app.kubernetes.io/part-of": app.get("partOf", name),
    "app.kubernetes.io/component": "backup",
    "app.kubernetes.io/managed-by": "kustomize",
    "platform.scope": "project",
}
minute = number % 120  # Not all the apps at the same time.

cronjob = {
    "apiVersion": "batch/v1",
    "kind": "CronJob",
    "metadata": {"name": job, "namespace": namespace, "labels": {**labels, "paas.dev/app": name}},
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
                "metadata": {"labels": labels},
                "spec": {
                    "restartPolicy": "Never",
                    "automountServiceAccountToken": False,
                    # The user of the apps: it reads their files, and SQLite databases in use.
                    "securityContext": {
                        "runAsNonRoot": True,
                        "runAsUser": 1001,
                        "runAsGroup": 1001,
                        "fsGroup": 1001,
                        "seccompProfile": {"type": "RuntimeDefault"},
                    },
                    "containers": [{
                        "name": "backup",
                        "image": os.environ.get("PAAS_BACKUP_IMAGE") or "ghcr.io/lamallamadel/paas-backup:dev",
                        "imagePullPolicy": "IfNotPresent",
                        "command": ["paas-backup-files"],
                        "env": [{"name": "BACKUP_NAME", "value": f"{namespace}.{name}"}],
                        "envFrom": [{"secretRef": {"name": "paas-backup-storage", "optional": True}}],
                        "resources": {
                            "requests": {"cpu": "50m", "memory": "64Mi"},
                            "limits": {"cpu": "500m", "memory": "256Mi"},
                        },
                        "volumeMounts": [{"name": "tmp", "mountPath": "/tmp"}, *(
                            {"name": f"volume-{i}", "mountPath": f"/volumes/{claim}"} for i, claim in enumerate(claims))],
                        "securityContext": {
                            "allowPrivilegeEscalation": False,
                            "readOnlyRootFilesystem": True,
                            "capabilities": {"drop": ["ALL"]},
                        },
                    }],
                    "volumes": [{"name": "tmp", "emptyDir": {}}, *(
                        {"name": f"volume-{i}", "persistentVolumeClaim": {"claimName": claim}} for i, claim in enumerate(claims))],
                },
            },
        }},
    },
}

egress = {
    "apiVersion": "networking.k8s.io/v1",
    "kind": "NetworkPolicy",
    "metadata": {"name": f"{job}-egress", "namespace": namespace},
    "spec": {
        "podSelector": {"matchLabels": {"app.kubernetes.io/name": job}},
        "policyTypes": ["Egress"],
        "egress": [{
            "to": [{"ipBlock": {"cidr": "0.0.0.0/0", "except": [
                "10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16",
            ]}}],
            "ports": [{"protocol": "TCP", "port": 443}],
        }],
    },
}
print(yaml.safe_dump_all([cronjob, egress], sort_keys=False))
