from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any

import yaml

from .project_contract import find_project_contract


def _kubeconfig(root: Path) -> str:
    explicit = os.environ.get("PAAS_KUBECONFIG_PATH")
    if explicit is not None:
        return explicit
    kubeconfig_env = os.environ.get("KUBECONFIG")
    if kubeconfig_env:
        return kubeconfig_env
    if os.environ.get("PAAS_K8S_AUTH_MODE") == "incluster":
        return ""
    return str(root / ".kube" / "paas-dev-k3s.yaml")


def _shell_env(kubeconfig: str) -> dict[str, str]:
    env = dict(os.environ)
    home = env.get("HOME", "/home/ubuntu")
    env["PATH"] = f"{home}/bin:{env.get('PATH', '')}"
    if kubeconfig:
        env["KUBECONFIG"] = kubeconfig
    return env


def _load_project(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    data = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"project contract must be a YAML object: {project_path}")
    return data


def _project_namespace(project: dict[str, Any], project_name: str) -> str:
    scope = str(project.get("scope") or "project")
    namespace = project.get("namespace")
    if isinstance(namespace, dict) and namespace.get("name"):
        return str(namespace["name"])
    return f"platform-{project_name}" if scope == "platform" else f"project-{project_name}"


def _kubectl_pods_by_app(root: Path, namespace: str) -> dict[str, str]:
    kubeconfig = _kubeconfig(root)
    args = ["kubectl", "get", "pods", "-n", namespace, "-o", "json"]

    result = subprocess.run(
        args,
        cwd=str(root),
        env=_shell_env(kubeconfig),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=30,
    )
    if result.returncode != 0 or not result.stdout.strip():
        return {}

    try:
        payload = json.loads(result.stdout)
    except json.JSONDecodeError:
        return {}

    pods_by_app: dict[str, str] = {}
    for pod in payload.get("items", []) if isinstance(payload, dict) else []:
        if not isinstance(pod, dict):
            continue
        metadata = pod.get("metadata") or {}
        status = pod.get("status") or {}
        labels = metadata.get("labels") or {}
        if not isinstance(labels, dict):
            labels = {}
        app_label = str(labels.get("app.kubernetes.io/name") or "")
        if not app_label:
            continue
        phase = str(status.get("phase") or "Unknown")
        current = pods_by_app.get(app_label)
        if not current or phase == "Running":
            pods_by_app[app_label] = phase

    return pods_by_app


def _phase_to_status(phase: str | None) -> str:
    if not phase:
        return "unknown"
    if phase == "Running":
        return "running"
    if phase == "Pending":
        return "pending"
    if phase in {"Failed", "CrashLoopBackOff"}:
        return "error"
    return "unknown"


def project_topology_json(root: Path, project_name: str) -> dict[str, Any]:
    project = _load_project(root, project_name)
    namespace = _project_namespace(project, project_name)
    pods_by_app = _kubectl_pods_by_app(root, namespace)

    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, str]] = []

    services = project.get("services") or {}
    if isinstance(services, dict):
        for svc_name, svc_config in services.items():
            if not isinstance(svc_config, dict):
                continue
            mode = str(svc_config.get("mode") or "none")
            if mode == "none":
                continue

            if mode == "dedicated":
                pod_phase = pods_by_app.get(str(svc_name)) or pods_by_app.get(f"{project_name}-{svc_name}")
                status = _phase_to_status(pod_phase)
            else:
                status = "running"

            nodes.append({
                "id": str(svc_name),
                "type": "service",
                "mode": mode,
                "status": status,
            })

    apps = project.get("apps") or []
    if isinstance(apps, list):
        for app_def in apps:
            if not isinstance(app_def, dict):
                continue
            if "ref" in app_def:
                continue

            app_id = str(app_def.get("name") or "")
            if not app_id:
                continue

            attached_services = app_def.get("attachedServices") or []
            attached = [
                str(item.get("service"))
                for item in attached_services
                if isinstance(item, dict) and item.get("service")
            ]

            depends_on_raw = app_def.get("dependsOn") or []
            depends_on = [str(item) for item in depends_on_raw] if isinstance(depends_on_raw, list) else []

            ingress = app_def.get("ingress") if isinstance(app_def.get("ingress"), dict) else {}
            exposure = app_def.get("exposure") or ("public" if ingress.get("host") else "internal")
            status = _phase_to_status(pods_by_app.get(app_id))

            node: dict[str, Any] = {
                "id": app_id,
                "type": "app",
                "exposure": exposure,
                "status": status,
            }
            if ingress.get("host"):
                node["ingress"] = ingress.get("host")
            if app_def.get("port") is not None:
                node["port"] = app_def.get("port")
            if attached:
                node["attachedServices"] = attached
            if depends_on:
                node["dependsOn"] = depends_on

            nodes.append(node)

            for service in attached:
                edges.append({"from": app_id, "to": service, "type": "attached-service"})
            for dependency in depends_on:
                edges.append({"from": app_id, "to": dependency, "type": "depends-on"})

    return {
        "project": project_name,
        "namespace": namespace,
        "nodes": nodes,
        "edges": edges,
    }
