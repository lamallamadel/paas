from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .k8s_runtime import shared_kubectl_json


SHARED_NAMESPACE = "platform-shared"
OBSERVABILITY_NAMESPACE = "platform-observability"
INGRESS_SELECTOR = "app.kubernetes.io/name=traefik"


def _deployment_name(metadata: dict[str, Any]) -> str | None:
    for owner in metadata.get("ownerReferences") or []:
        if owner.get("kind") == "ReplicaSet":
            # ReplicaSets are named <deployment>-<hash>.
            return str(owner.get("name", "")).rpartition("-")[0] or None
    return None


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
        # Finished or leaving pods say nothing about the health of the component.
        if status.get("phase") == "Succeeded" or metadata.get("deletionTimestamp"):
            continue
        containers = status.get("containerStatuses") or []
        waiting = [((item.get("state") or {}).get("waiting") or {}).get("reason") for item in containers]
        pods.append(
            {
                "name": metadata.get("name", "unknown"),
                "namespace": metadata.get("namespace"),
                "deployment": _deployment_name(metadata),
                "phase": status.get("phase") or "Unknown",
                "node": spec.get("nodeName"),
                "readyContainers": sum(1 for item in containers if item.get("ready")),
                "totalContainers": len(spec.get("containers") or containers),
                "restartCount": sum(int(item.get("restartCount") or 0) for item in containers),
                "waitingReason": next((reason for reason in waiting if reason), None),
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


def _is_ready(pod: dict[str, Any]) -> bool:
    # A pod in a crash loop keeps the phase "Running": only its containers tell the truth.
    return pod["phase"] == "Running" and 0 < pod["totalContainers"] <= pod["readyContainers"]


def _component_status(pods: list[dict[str, Any]], pods_error: str | None) -> str:
    if pods_error:
        return "unknown"
    ready = sum(1 for pod in pods if _is_ready(pod))
    if ready == 0:
        return "error"
    return "ok" if ready == len(pods) else "warn"


def _label(item: dict[str, Any]) -> str | None:
    return ((item.get("metadata") or {}).get("labels") or {}).get("app.kubernetes.io/name")


def _namespace_objects(root: Path, namespace: str) -> tuple[dict[str, list[dict[str, Any]]], str | None]:
    """The pods, services and volumes of a namespace, by kind."""
    raw, error = shared_kubectl_json(root, ["get", "pods,svc,pvc", "-n", namespace, "-o", "json"])
    found: dict[str, list[dict[str, Any]]] = {"Pod": [], "Service": [], "PersistentVolumeClaim": []}
    for item in (raw or {}).get("items") or []:
        if item.get("kind") in found:
            found[item["kind"]].append(item)
    return found, error


def _shared_component_json(
    root: Path,
    *,
    component: str,
    service_name: str,
    label_name: str,
    include_configmap: str | None = None,
) -> dict[str, Any]:
    # The same question for every shared component: the home page shows them all at once.
    found, error = _namespace_objects(root, SHARED_NAMESPACE)
    warnings = [f"resources: {error}"] if error else []
    named = {
        kind: {"items": [item for item in items if _label(item) == label_name]}
        for kind, items in found.items()
    }
    service = next((item for item in found["Service"] if item["metadata"].get("name") == service_name), None)
    if not error and service is None:
        warnings.append(f"service: {service_name} not found")

    pods = _pods_payload(named["Pod"])
    payload: dict[str, Any] = {
        "component": component,
        "status": _component_status(pods, error),
        "pods": pods,
        "service": _service_payload(service, service_name),
        "pvc": _pvc_payload(named["PersistentVolumeClaim"]),
    }

    if warnings:
        payload["warnings"] = warnings

    if include_configmap:
        config_raw, config_error = shared_kubectl_json(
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


# Saved every six hours, plus the time of a slow or repeated backup.
BACKUP_MAX_AGE = timedelta(hours=8)


def _backup_payload(cronjob: dict[str, Any]) -> dict[str, Any]:
    metadata, status = cronjob.get("metadata") or {}, cronjob.get("status") or {}
    success = status.get("lastSuccessfulTime")
    since = datetime.fromisoformat(success or metadata["creationTimestamp"])
    late = datetime.now(timezone.utc) - since > BACKUP_MAX_AGE
    return {
        "name": metadata.get("name", "unknown"),
        "namespace": metadata.get("namespace"),
        # Set when it saves the volumes of an app, and not a database.
        "app": (metadata.get("labels") or {}).get("paas.dev/app"),
        "lastSuccess": success,
        "state": "late" if late else "ok" if success else "waiting",
    }


def platform_database_json(root: Path) -> dict[str, Any]:
    return _shared_component_json(
        root,
        component="postgres",
        service_name="postgres",
        label_name="postgres",
    )


def platform_backups_json(root: Path) -> dict[str, Any]:
    """The regular copies of the databases and of the files of the apps."""
    raw, error = shared_kubectl_json(
        root, ["get", "cronjobs", "-A", "-l", "app.kubernetes.io/component=backup", "-o", "json"])
    if raw is None:
        return {"component": "backups", "status": "unknown", "backups": None, "warnings": [f"backups: {error}"]}
    backups = [_backup_payload(item) for item in raw.get("items") or []]
    healthy = backups and all(backup["state"] != "late" for backup in backups)
    return {"component": "backups", "status": "ok" if healthy else "warn", "backups": backups}


def platform_cache_json(root: Path) -> dict[str, Any]:
    return _shared_component_json(
        root,
        component="redis",
        service_name="redis",
        label_name="redis",
        include_configmap="redis-config",
    )


def platform_auth_json(root: Path) -> dict[str, Any]:
    return _shared_component_json(root, component="auth", service_name="auth", label_name="auth")


def platform_messaging_json(root: Path) -> dict[str, Any]:
    return _shared_component_json(root, component="event-bus", service_name="event-bus", label_name="event-bus")


def platform_edge_json(root: Path) -> dict[str, Any]:
    warnings: list[str] = []
    pods_raw, pods_error = shared_kubectl_json(root, ["get", "pods", "-A", "-l", INGRESS_SELECTOR, "-o", "json"])
    if pods_error:
        warnings.append(f"pods: {pods_error}")
    pods = _pods_payload(pods_raw)

    raw, error = shared_kubectl_json(root, ["get", "ingress", "-A", "-o", "json"])
    if error:
        warnings.append(f"ingress: {error}")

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
    payload: dict[str, Any] = {
        "component": "edge",
        "status": _component_status(pods, pods_error),
        "pods": pods,
        "ingressCount": len(items) if isinstance(items, list) else 0,
        "exposedHostCount": len(exposed_hosts),
        "exposedHosts": exposed_hosts,
        "routes": routes,
    }
    if warnings:
        payload["warnings"] = warnings
    return payload


def platform_observability_json(root: Path) -> dict[str, Any]:
    found, error = _namespace_objects(root, OBSERVABILITY_NAMESPACE)
    pods = _pods_payload({"items": found["Pod"]})
    payload: dict[str, Any] = {
        "component": "observability",
        "status": _component_status(pods, error),
        "namespaces": [OBSERVABILITY_NAMESPACE],
        "pods": pods,
        "services": [
            {**_service_payload(service, "unknown"), "namespace": OBSERVABILITY_NAMESPACE}
            for service in found["Service"]
        ],
        "pvc": _pvc_payload({"items": found["PersistentVolumeClaim"]}),
    }
    if error:
        payload["warnings"] = [f"resources: {error}"]
    return payload


def platform_module_json(root: Path, module: str) -> dict[str, Any]:
    if module == "database":
        return platform_database_json(root)
    if module == "cache":
        return platform_cache_json(root)
    if module == "auth":
        return platform_auth_json(root)
    if module == "messaging":
        return platform_messaging_json(root)
    if module == "edge":
        return platform_edge_json(root)
    if module == "observability":
        return platform_observability_json(root)
    if module == "backups":
        return platform_backups_json(root)
    raise ValueError(f"unsupported platform module: {module}")
