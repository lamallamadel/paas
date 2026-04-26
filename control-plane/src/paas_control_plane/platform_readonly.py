from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any


SHARED_NAMESPACE = "platform-shared"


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


def _kubectl_json(root: Path, args: list[str]) -> tuple[dict[str, Any] | None, str | None]:
    kubeconfig = _kubeconfig(root)
    try:
        result = subprocess.run(
            ["kubectl", *args],
            cwd=str(root),
            env=_shell_env(kubeconfig),
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            timeout=30,
        )
    except Exception as exc:
        return None, str(exc)

    if result.returncode != 0:
        return None, result.stderr.strip() or result.stdout.strip() or f"kubectl exited with {result.returncode}"

    try:
        payload = json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        return None, f"kubectl returned invalid JSON: {exc}"

    if not isinstance(payload, dict):
        return None, "kubectl JSON output must be an object"

    return payload, None


def _pods_payload(raw: dict[str, Any] | None) -> list[dict[str, Any]]:
    items = raw.get("items", []) if isinstance(raw, dict) else []
    if not isinstance(items, list):
        return []
    pods = []
    for pod in items:
        if not isinstance(pod, dict):
            continue
        metadata = pod.get("metadata") or {}
        spec = pod.get("spec") or {}
        status = pod.get("status") or {}
        pods.append(
            {
                "name": metadata.get("name", "unknown"),
                "phase": status.get("phase") or "Unknown",
                "node": spec.get("nodeName"),
            }
        )
    return pods


def _pvc_payload(raw: dict[str, Any] | None) -> list[dict[str, Any]]:
    items = raw.get("items", []) if isinstance(raw, dict) else []
    if not isinstance(items, list):
        return []
    pvcs = []
    for pvc in items:
        if not isinstance(pvc, dict):
            continue
        metadata = pvc.get("metadata") or {}
        status = pvc.get("status") or {}
        spec = pvc.get("spec") or {}
        resources = spec.get("resources") or {}
        requests = resources.get("requests") or {}
        pvcs.append(
            {
                "name": metadata.get("name", "unknown"),
                "status": status.get("phase") or "Unknown",
                "storage": requests.get("storage"),
            }
        )
    return pvcs


def _service_payload(raw: dict[str, Any] | None, service_name: str) -> dict[str, Any]:
    metadata = raw.get("metadata", {}) if isinstance(raw, dict) else {}
    spec = raw.get("spec", {}) if isinstance(raw, dict) else {}
    return {
        "name": metadata.get("name", service_name),
        "clusterIP": spec.get("clusterIP"),
        "ports": spec.get("ports") or [],
    }


def _component_status(pods: list[dict[str, Any]], warnings: list[str]) -> str:
    if warnings and not pods:
        return "error"
    if not pods:
        return "error"
    if any(pod.get("phase") != "Running" for pod in pods):
        return "warn"
    return "ok"


def _shared_component_json(
    root: Path,
    *,
    component: str,
    service_name: str,
    label_name: str,
    include_configmap: str | None = None,
) -> dict[str, Any]:
    warnings: list[str] = []

    pods_raw, pods_error = _kubectl_json(
        root,
        ["get", "pods", "-n", SHARED_NAMESPACE, "-l", f"app.kubernetes.io/name={label_name}", "-o", "json"],
    )
    if pods_error:
        warnings.append(f"pods: {pods_error}")

    svc_raw, svc_error = _kubectl_json(
        root,
        ["get", "svc", service_name, "-n", SHARED_NAMESPACE, "-o", "json"],
    )
    if svc_error:
        warnings.append(f"service: {svc_error}")

    pvc_raw, pvc_error = _kubectl_json(
        root,
        ["get", "pvc", "-n", SHARED_NAMESPACE, "-l", f"app.kubernetes.io/name={label_name}", "-o", "json"],
    )
    if pvc_error:
        warnings.append(f"pvc: {pvc_error}")

    pods = _pods_payload(pods_raw)
    payload: dict[str, Any] = {
        "component": component,
        "status": _component_status(pods, warnings),
        "pods": pods,
        "service": _service_payload(svc_raw, service_name),
        "pvc": _pvc_payload(pvc_raw),
    }

    if warnings:
        payload["warnings"] = warnings

    if include_configmap:
        config_raw, config_error = _kubectl_json(
            root,
            ["get", "configmap", include_configmap, "-n", SHARED_NAMESPACE, "-o", "json"],
        )
        if config_error:
            payload.setdefault("warnings", []).append(f"configmap: {config_error}")
            payload["config"] = {"name": include_configmap, "keys": []}
        else:
            metadata = config_raw.get("metadata", {}) if config_raw else {}
            data = config_raw.get("data", {}) if config_raw else {}
            payload["config"] = {
                "name": metadata.get("name", include_configmap),
                "keys": sorted(data.keys()) if isinstance(data, dict) else [],
            }

    return payload


def platform_database_json(root: Path) -> dict[str, Any]:
    return _shared_component_json(
        root,
        component="postgres",
        service_name="postgres",
        label_name="postgres",
    )


def platform_cache_json(root: Path) -> dict[str, Any]:
    return _shared_component_json(
        root,
        component="redis",
        service_name="redis",
        label_name="redis",
        include_configmap="redis-config",
    )


def platform_storage_json(root: Path) -> dict[str, Any]:
    return _shared_component_json(
        root,
        component="object-storage",
        service_name="object-storage",
        label_name="object-storage",
    )


def platform_edge_json(root: Path) -> dict[str, Any]:
    raw, error = _kubectl_json(root, ["get", "ingress", "-A", "-o", "json"])
    if error:
        return {
            "component": "edge",
            "status": "warn",
            "ingressCount": 0,
            "exposedHostCount": 0,
            "exposedHosts": [],
            "routes": [],
            "warnings": [error],
        }

    items = raw.get("items", []) if isinstance(raw, dict) else []
    routes: list[dict[str, Any]] = []
    for ingress in items if isinstance(items, list) else []:
        if not isinstance(ingress, dict):
            continue
        metadata = ingress.get("metadata") or {}
        spec = ingress.get("spec") or {}
        rules = spec.get("rules") or []
        for rule in rules if isinstance(rules, list) else []:
            if not isinstance(rule, dict):
                continue
            http = rule.get("http") or {}
            paths = http.get("paths") or []
            for path in paths if isinstance(paths, list) else []:
                if not isinstance(path, dict):
                    continue
                backend = path.get("backend") or {}
                service = backend.get("service") or {}
                port = service.get("port") or {}
                routes.append(
                    {
                        "namespace": metadata.get("namespace"),
                        "ingress": metadata.get("name"),
                        "className": spec.get("ingressClassName"),
                        "host": rule.get("host"),
                        "path": path.get("path") or "/",
                        "service": service.get("name"),
                        "servicePort": port.get("number") if port.get("number") is not None else port.get("name"),
                    }
                )

    exposed_hosts = sorted({route["host"] for route in routes if route.get("host")})
    return {
        "component": "edge",
        "status": "warn" if not routes else "ok",
        "ingressCount": len(items) if isinstance(items, list) else 0,
        "exposedHostCount": len(exposed_hosts),
        "exposedHosts": exposed_hosts,
        "routes": routes,
    }


def _is_observability_name(name: str) -> bool:
    lower = name.lower()
    return any(term in lower for term in ["grafana", "prometheus", "loki", "tempo", "observability", "monitoring"])


def _is_observability_labels(labels: dict[str, Any] | None) -> bool:
    if not labels:
        return False
    blob = " ".join([*map(str, labels.keys()), *map(str, labels.values())]).lower()
    return any(term in blob for term in ["grafana", "prometheus", "loki", "tempo", "observability", "monitoring"])


def platform_observability_json(root: Path) -> dict[str, Any]:
    warnings: list[str] = []
    pods_raw, pods_error = _kubectl_json(root, ["get", "pods", "-A", "-o", "json"])
    if pods_error:
        warnings.append(f"pods: {pods_error}")

    services_raw, services_error = _kubectl_json(root, ["get", "svc", "-A", "-o", "json"])
    if services_error:
        warnings.append(f"services: {services_error}")

    pod_items = pods_raw.get("items", []) if isinstance(pods_raw, dict) else []
    service_items = services_raw.get("items", []) if isinstance(services_raw, dict) else []

    pods = []
    for pod in pod_items if isinstance(pod_items, list) else []:
        if not isinstance(pod, dict):
            continue
        metadata = pod.get("metadata") or {}
        labels = metadata.get("labels") or {}
        if not (_is_observability_name(str(metadata.get("name") or "")) or _is_observability_labels(labels if isinstance(labels, dict) else {})):
            continue
        spec = pod.get("spec") or {}
        status = pod.get("status") or {}
        pods.append(
            {
                "name": metadata.get("name"),
                "namespace": metadata.get("namespace"),
                "phase": status.get("phase") or "Unknown",
                "node": spec.get("nodeName"),
            }
        )

    services = []
    for service in service_items if isinstance(service_items, list) else []:
        if not isinstance(service, dict):
            continue
        metadata = service.get("metadata") or {}
        labels = metadata.get("labels") or {}
        if not (_is_observability_name(str(metadata.get("name") or "")) or _is_observability_labels(labels if isinstance(labels, dict) else {})):
            continue
        spec = service.get("spec") or {}
        services.append(
            {
                "name": metadata.get("name"),
                "namespace": metadata.get("namespace"),
                "clusterIP": spec.get("clusterIP"),
                "ports": spec.get("ports") or [],
            }
        )

    namespaces = sorted({item["namespace"] for item in [*pods, *services] if item.get("namespace")})
    status = "warn" if not pods and not services else ("warn" if any(pod.get("phase") != "Running" for pod in pods) else "ok")

    payload: dict[str, Any] = {
        "component": "observability",
        "status": status,
        "namespaces": namespaces,
        "pods": pods,
        "services": services,
    }
    if warnings:
        payload["warnings"] = warnings
    return payload


def platform_module_json(root: Path, module: str) -> dict[str, Any]:
    if module == "database":
        return platform_database_json(root)
    if module == "cache":
        return platform_cache_json(root)
    if module == "storage":
        return platform_storage_json(root)
    if module == "edge":
        return platform_edge_json(root)
    if module == "observability":
        return platform_observability_json(root)
    raise ValueError(f"unsupported platform module: {module}")
