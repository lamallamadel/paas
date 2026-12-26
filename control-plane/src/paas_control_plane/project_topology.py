from __future__ import annotations

from pathlib import Path
from typing import Any

from .k8s_runtime import try_kubectl_json

import yaml

from .app_readonly import find_app_contract
from .project_contract import find_project_contract




def _load_project(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    data = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"project contract must be a YAML object: {project_path}")
    return data


def _load_referenced_app(root: Path, ref: str) -> dict[str, Any] | None:
    try:
        path = find_app_contract(root, Path(ref).name.removesuffix(".app.yaml"))
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, yaml.YAMLError):
        return None
    return data if isinstance(data, dict) else None


def _project_namespace(project: dict[str, Any], project_name: str) -> str:
    scope = str(project.get("scope") or "project")
    namespace = project.get("namespace")
    if isinstance(namespace, dict) and namespace.get("name"):
        return str(namespace["name"])
    return f"platform-{project_name}" if scope == "platform" else f"project-{project_name}"


def _kubectl_pods_by_app(root: Path, namespace: str) -> dict[str, str]:
    payload, error = try_kubectl_json(
        root,
        ["get", "pods", "-n", namespace, "-o", "json"],
        timeout=15,
    )
    if error or not payload:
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
                app_def = _load_referenced_app(root, str(app_def["ref"]))
                if app_def is None:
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
