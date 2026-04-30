from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from .legacy_runtime import run_paas_json_required
from .k8s_runtime import try_kubectl_json


def _examples_dir(root: Path) -> Path:
    return root / "infra" / "platform-contract" / "examples"


def _load_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"app contract must be a YAML object: {path}")
    return data


def find_app_contract(root: Path, app_name: str) -> Path:
    examples = _examples_dir(root)

    for path in sorted(examples.glob("*.app.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        if data.get("name") == app_name:
            return path

    fallback = examples / f"{app_name}.app.yaml"
    if fallback.exists():
        return fallback

    raise FileNotFoundError(f"app contract not found for app: {app_name}")


def list_app_contracts(root: Path) -> list[tuple[str, Path]]:
    apps: list[tuple[str, Path]] = []
    for path in sorted(_examples_dir(root).glob("*.app.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        name = str(data.get("name") or path.name.removesuffix(".app.yaml"))
        apps.append((name, path))
    return apps



def _allowed_exit_codes(command: str) -> set[int]:
    if command in {"doctor", "diff"}:
        return {0, 1, 2}
    return {0, 2}


def _run_runtime_command(root: Path, command: str, contract_path: Path) -> dict[str, Any]:
    if command not in {"info", "status", "health", "events", "doctor", "diff", "metrics"}:
        raise ValueError(f"unsupported app readonly command: {command}")

    return run_paas_json_required(
        root,
        command,
        selector=("--app", contract_path),
        allowed_exit_codes=_allowed_exit_codes(command),
    )


def _app_status_fallback(doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": doc.get("name"),
        "namespace": doc.get("namespace", "unknown"),
        "status": "unknown",
        "warnings": ["Live app status is not available"],
        "deployments": [],
        "pods": [],
        "services": [],
        "ingresses": [],
        "pvcs": [],
    }


def _direct_app_info(root: Path, contract_path: Path) -> dict[str, Any]:
    doc = _load_yaml(contract_path)
    name = str(doc.get("name") or contract_path.name.removesuffix(".app.yaml"))

    try:
        status_payload = _run_runtime_command(root, "status", contract_path)
    except Exception as exc:
        status_payload = _app_status_fallback(doc)
        status_payload["warnings"] = [f"Unable to resolve live app status via control-plane runtime helper: {exc}"]

    host = (doc.get("ingress") or {}).get("host") if isinstance(doc.get("ingress"), dict) else None
    warnings = status_payload.get("warnings", [])
    if not isinstance(warnings, list):
        warnings = [str(warnings)]

    return {
        "name": name,
        "namespace": doc.get("namespace", "unknown"),
        "image": doc.get("image", "unknown"),
        "replicas": doc.get("replicas", 1),
        "port": doc.get("port"),
        "host": host,
        "url": f"http://{host}" if host else None,
        "profile": doc.get("profile", "default"),
        "contract": str(contract_path.resolve()),
        "healthPath": doc.get("healthPath", "/"),
        "scope": doc.get("scope"),
        "ingress": doc.get("ingress"),
        "service": doc.get("service"),
        "resources": doc.get("resources"),
        "configMapData": doc.get("configMapData"),
        "pvcMounts": doc.get("pvcMounts"),
        "secretName": doc.get("secretName"),
        "env": doc.get("env"),
        "deploymentStrategy": doc.get("deploymentStrategy"),
        "warnings": warnings,
        "status": status_payload.get("status", "unknown"),
        "live": {
            "deployments": status_payload.get("deployments", []),
            "pods": status_payload.get("pods", []),
            "services": status_payload.get("services", []),
            "ingresses": status_payload.get("ingresses", []),
            "pvcs": status_payload.get("pvcs", []),
        },
    }


def _summarize_app_status(deployments: list[dict[str, Any]], pods: list[dict[str, Any]]) -> str:
    if any(pod.get("phase") in {"Failed", "CrashLoopBackOff"} for pod in pods):
        return "error"

    if deployments:
        any_ready = any(int(d.get("readyReplicas") or 0) > 0 for d in deployments)
        any_unready = any(int(d.get("readyReplicas") or 0) < int(d.get("replicas") or 0) for d in deployments)
        if any_ready and not any_unready:
            return "running"
        if any_ready or any_unready:
            return "pending"

    if pods:
        if all(
            int(pod.get("readyContainers") or 0) == int(pod.get("totalContainers") or 0)
            and pod.get("phase") == "Running"
            for pod in pods
        ):
            return "running"
        return "pending"

    return "unknown"


def _map_deployments(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        spec = item.get("spec", {}) if isinstance(item, dict) else {}
        status = item.get("status", {}) if isinstance(item, dict) else {}
        template = spec.get("template", {}) if isinstance(spec, dict) else {}
        pod_spec = template.get("spec", {}) if isinstance(template, dict) else {}
        containers = pod_spec.get("containers", []) if isinstance(pod_spec, dict) else []
        metadata = item.get("metadata", {}) if isinstance(item, dict) else {}
        items.append(
            {
                "name": metadata.get("name"),
                "namespace": metadata.get("namespace"),
                "replicas": spec.get("replicas", 0) or 0,
                "readyReplicas": status.get("readyReplicas", 0) or 0,
                "availableReplicas": status.get("availableReplicas", 0) or 0,
                "updatedReplicas": status.get("updatedReplicas", 0) or 0,
                "image": containers[0].get("image") if containers and isinstance(containers[0], dict) else None,
                "observedGeneration": status.get("observedGeneration"),
            }
        )
    return items


def _map_pods(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        metadata = item.get("metadata", {}) if isinstance(item, dict) else {}
        status_obj = item.get("status", {}) if isinstance(item, dict) else {}
        spec = item.get("spec", {}) if isinstance(item, dict) else {}
        statuses = status_obj.get("containerStatuses") or []
        ready = sum(1 for status in statuses if isinstance(status, dict) and status.get("ready"))
        restart_count = sum(int(status.get("restartCount", 0) or 0) for status in statuses if isinstance(status, dict))
        waiting_reason = next(
            (
                status.get("state", {}).get("waiting", {}).get("reason")
                for status in statuses
                if isinstance(status, dict) and status.get("state", {}).get("waiting", {}).get("reason")
            ),
            None,
        )
        items.append(
            {
                "name": metadata.get("name"),
                "phase": waiting_reason or status_obj.get("phase"),
                "readyContainers": ready,
                "totalContainers": len(statuses),
                "restartCount": restart_count,
                "nodeName": spec.get("nodeName"),
                "waitingReason": waiting_reason,
            }
        )
    return items


def _map_services(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        metadata = item.get("metadata", {}) if isinstance(item, dict) else {}
        spec = item.get("spec", {}) if isinstance(item, dict) else {}
        ports: list[dict[str, Any]] = []
        for port in spec.get("ports") or []:
            if not isinstance(port, dict):
                continue
            ports.append(
                {
                    "name": port.get("name"),
                    "port": port.get("port"),
                    "targetPort": port.get("targetPort"),
                    "protocol": port.get("protocol"),
                }
            )
        items.append(
            {
                "name": metadata.get("name"),
                "type": spec.get("type"),
                "clusterIP": spec.get("clusterIP"),
                "ports": ports,
            }
        )
    return items


def _map_ingresses(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        metadata = item.get("metadata", {}) if isinstance(item, dict) else {}
        spec = item.get("spec", {}) if isinstance(item, dict) else {}
        rules = spec.get("rules") or []
        items.append(
            {
                "name": metadata.get("name"),
                "className": spec.get("ingressClassName"),
                "hosts": [rule.get("host") for rule in rules if isinstance(rule, dict) and rule.get("host")],
            }
        )
    return items


def _map_pvcs(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        metadata = item.get("metadata", {}) if isinstance(item, dict) else {}
        spec = item.get("spec", {}) if isinstance(item, dict) else {}
        status = item.get("status", {}) if isinstance(item, dict) else {}
        items.append(
            {
                "name": metadata.get("name"),
                "status": status.get("phase"),
                "storageClassName": spec.get("storageClassName"),
                "accessModes": status.get("accessModes") or spec.get("accessModes") or [],
                "capacity": (status.get("capacity") or {}).get("storage"),
            }
        )
    return items


def _direct_app_status(root: Path, contract_path: Path) -> dict[str, Any]:
    doc = _load_yaml(contract_path)
    name = str(doc.get("name") or contract_path.name.removesuffix(".app.yaml"))
    namespace = str(doc.get("namespace") or "unknown")
    host = (doc.get("ingress") or {}).get("host") if isinstance(doc.get("ingress"), dict) else None

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "host": host,
        "contract": str(contract_path.resolve()),
        "warnings": [],
        "deployments": [],
        "pods": [],
        "services": [],
        "ingresses": [],
        "pvcs": [],
        "status": "unknown",
    }

    if namespace == "unknown":
        payload["warnings"].append("app namespace is not defined in contract")
        return payload

    label = f"app.kubernetes.io/name={name}"
    result, error = try_kubectl_json(
        root,
        ["-n", namespace, "get", "deploy,pods,svc,ingress,pvc", "-l", label, "-o", "json"],
    )

    if error:
        payload["warnings"].append(f"resources: {error}")
    else:
        grouped: dict[str, dict[str, list[dict[str, Any]]]] = {
            "Deployment": {"items": []},
            "Pod": {"items": []},
            "Service": {"items": []},
            "Ingress": {"items": []},
            "PersistentVolumeClaim": {"items": []},
        }
        for item in (result or {}).get("items", []):
            if not isinstance(item, dict):
                continue
            kind = item.get("kind")
            if kind in grouped:
                grouped[kind]["items"].append(item)

        payload["deployments"] = _map_deployments(grouped["Deployment"])
        payload["pods"] = _map_pods(grouped["Pod"])
        payload["services"] = _map_services(grouped["Service"])
        payload["ingresses"] = _map_ingresses(grouped["Ingress"])
        payload["pvcs"] = _map_pvcs(grouped["PersistentVolumeClaim"])

    payload["status"] = _summarize_app_status(payload["deployments"], payload["pods"])
    return payload


def _direct_app_health(root: Path, contract_path: Path) -> dict[str, Any]:
    doc = _load_yaml(contract_path)
    name = str(doc.get("name") or contract_path.name.removesuffix(".app.yaml"))
    namespace = str(doc.get("namespace") or "unknown")
    health_path = doc.get("healthPath", "/")

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "healthPath": health_path,
        "warnings": [],
        "healthy": None,
        "podConditions": [],
        "probes": {
            "readiness": None,
            "liveness": None,
        },
    }

    if namespace == "unknown":
        payload["warnings"].append("app namespace is not defined in contract")
        return payload

    label = f"app.kubernetes.io/name={name}"
    pods_result, pods_error = try_kubectl_json(
        root,
        ["-n", namespace, "get", "pods", "-l", label, "-o", "json"],
    )

    if pods_error:
        payload["warnings"].append(f"pods: {pods_error}")
        return payload

    all_ready = True
    any_pod = False

    for item in (pods_result or {}).get("items", []):
        if not isinstance(item, dict):
            continue

        any_pod = True
        metadata = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
        status_obj = item.get("status") if isinstance(item.get("status"), dict) else {}
        spec = item.get("spec") if isinstance(item.get("spec"), dict) else {}

        pod_name = metadata.get("name", "")
        phase = status_obj.get("phase", "Unknown")
        conditions = status_obj.get("conditions") or []
        if not isinstance(conditions, list):
            conditions = []

        ready_cond = next(
            (condition for condition in conditions if isinstance(condition, dict) and condition.get("type") == "Ready"),
            None,
        )
        containers_ready_cond = next(
            (condition for condition in conditions if isinstance(condition, dict) and condition.get("type") == "ContainersReady"),
            None,
        )

        is_ready = isinstance(ready_cond, dict) and ready_cond.get("status") == "True"
        if not is_ready:
            all_ready = False

        payload["podConditions"].append({
            "pod": pod_name,
            "phase": phase,
            "ready": bool(is_ready),
            "containersReady": bool(
                isinstance(containers_ready_cond, dict)
                and containers_ready_cond.get("status") == "True"
            ),
            "message": ready_cond.get("message") if isinstance(ready_cond, dict) else None,
        })

        containers = spec.get("containers") or []
        if containers and payload["probes"]["readiness"] is None:
            container = containers[0] if isinstance(containers[0], dict) else {}
            readiness_probe = container.get("readinessProbe") if isinstance(container, dict) else None
            liveness_probe = container.get("livenessProbe") if isinstance(container, dict) else None

            if isinstance(readiness_probe, dict):
                http_get = readiness_probe.get("httpGet") if isinstance(readiness_probe.get("httpGet"), dict) else {}
                payload["probes"]["readiness"] = {
                    "path": http_get.get("path"),
                    "port": http_get.get("port"),
                    "periodSeconds": readiness_probe.get("periodSeconds"),
                }

            if isinstance(liveness_probe, dict):
                http_get = liveness_probe.get("httpGet") if isinstance(liveness_probe.get("httpGet"), dict) else {}
                payload["probes"]["liveness"] = {
                    "path": http_get.get("path"),
                    "port": http_get.get("port"),
                    "periodSeconds": liveness_probe.get("periodSeconds"),
                }

    payload["healthy"] = all_ready and any_pod
    return payload


def _map_app_events(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        if not isinstance(item, dict):
            continue
        involved = item.get("involvedObject") or {}
        if not isinstance(involved, dict):
            involved = {}
        metadata = item.get("metadata") or {}
        if not isinstance(metadata, dict):
            metadata = {}
        items.append(
            {
                "type": item.get("type"),
                "reason": item.get("reason"),
                "message": item.get("message"),
                "count": item.get("count", 1),
                "lastTimestamp": item.get("lastTimestamp")
                or item.get("eventTime")
                or metadata.get("creationTimestamp"),
                "involvedObject": {
                    "kind": involved.get("kind"),
                    "name": involved.get("name"),
                },
            }
        )
    return items


def _direct_app_events(root: Path, contract_path: Path) -> dict[str, Any]:
    doc = _load_yaml(contract_path)
    name = str(doc.get("name") or contract_path.name.removesuffix(".app.yaml"))
    namespace = str(doc.get("namespace") or "unknown")

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "warnings": [],
        "events": [],
    }

    if namespace == "unknown":
        payload["warnings"].append("app namespace is not defined in contract")
        return payload

    result, error = try_kubectl_json(
        root,
        ["-n", namespace, "get", "events", "--sort-by=.lastTimestamp", "-o", "json"],
    )
    if error:
        payload["warnings"].append(error)
        return payload

    payload["events"] = _map_app_events(result or {})
    return payload


def _fallback_app_info(name: str, contract_path: Path) -> dict[str, Any]:
    return {
        "name": name,
        "namespace": "unknown",
        "image": "unknown",
        "replicas": 0,
        "status": "unknown",
        "warnings": ["Unable to resolve app info via control-plane runtime helper"],
        "url": None,
        "profile": "default",
        "contract": str(contract_path.resolve()),
        "live": {
            "deployments": [],
            "pods": [],
            "services": [],
            "ingresses": [],
            "pvcs": [],
        },
    }


def app_info_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _direct_app_info(root, contract_path)


def app_status_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _direct_app_status(root, contract_path)


def list_apps_json(root: Path) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for name, contract_path in list_app_contracts(root):
        try:
            items.append(_direct_app_info(root, contract_path))
        except Exception:
            items.append(_fallback_app_info(name, contract_path))

    items.sort(key=lambda item: str(item.get("name") or ""))
    return {"items": items}


def app_health_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _direct_app_health(root, contract_path)


def app_events_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _direct_app_events(root, contract_path)


def app_doctor_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "doctor", contract_path)


def app_diff_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "diff", contract_path)


def app_metrics_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _run_runtime_command(root, "metrics", contract_path)
