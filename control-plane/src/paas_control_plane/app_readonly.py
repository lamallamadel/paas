from __future__ import annotations

import os
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml

from ._runtime import shell_env
from .embedded_apps import bundle_options, find_embedded_app, list_embedded_apps
from .k8s_runtime import run_kubectl, shared_kubectl_json
from .contract_registry import get_contract_record, list_contract_records, materialize_contract_record, registry_enabled


def app_url(host: str | None) -> str | None:
    scheme = "https" if os.environ.get("PAAS_TLS_ISSUER") else "http"
    return f"{scheme}://{host}" if host else None


def _examples_dir(root: Path) -> Path:
    return root / "infra" / "platform-contract" / "examples"


def _load_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"app contract must be a YAML object: {path}")
    return data


def find_app_contract(root: Path, app_name: str) -> Path:
    if registry_enabled():
        record = get_contract_record("app", app_name)
        embedded = find_embedded_app(root, app_name) if record is None else None
        if embedded is not None:
            return embedded
        if record is None:
            raise FileNotFoundError(f"app contract not found for app: {app_name}")
        return materialize_contract_record(root, record)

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

    embedded = find_embedded_app(root, app_name)
    if embedded is not None:
        return embedded

    raise FileNotFoundError(f"app contract not found for app: {app_name}")

def list_app_contracts(root: Path) -> list[tuple[str, Path]]:
    apps: list[tuple[str, Path]] = []

    if registry_enabled():
        for record in list_contract_records("app"):
            name = str(record["name"])
            path = materialize_contract_record(root, record)
            apps.append((name, path))
        return _with_embedded_apps(root, apps)

    for path in sorted(_examples_dir(root).glob("*.app.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        name = str(data.get("name") or path.name.removesuffix(".app.yaml"))
        apps.append((name, path))
    return _with_embedded_apps(root, apps)


def _with_embedded_apps(root: Path, apps: list[tuple[str, Path]]) -> list[tuple[str, Path]]:
    known = {name for name, _ in apps}
    return apps + [(name, path) for name, path in list_embedded_apps(root) if name not in known]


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
        status_payload = _direct_app_status(root, contract_path)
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
        "built": (doc.get("source") or {}).get("type") == "git",
        "replicas": doc.get("replicas", 1),
        "port": doc.get("port"),
        "host": host,
        "url": app_url(host),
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
    result, error = shared_kubectl_json(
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
    pods_result, pods_error = shared_kubectl_json(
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

    result, error = shared_kubectl_json(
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


def list_apps_json(root: Path, only: set[str] | None = None) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for name, contract_path in list_app_contracts(root):
        if only is not None and name not in only:
            continue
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


def _run_local_jsonless_command(root: Path, args: list[str], *, timeout: float = 60) -> tuple[int, str, str]:
    result = subprocess.run(
        args,
        cwd=str(root),
        env=shell_env(""),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=timeout,
    )
    return result.returncode, result.stdout, result.stderr


def _combined_message(stdout: str, stderr: str, fallback: str) -> str:
    return "\n".join(part for part in [stdout.strip(), stderr.strip()] if part).strip() or fallback


def _app_render_dir(root: Path, doc: dict[str, Any]) -> Path:
    return root / ".paas" / "rendered" / str(doc["name"])


def _direct_app_doctor(root: Path, contract_path: Path) -> dict[str, Any]:
    doc = _load_yaml(contract_path)
    name = str(doc.get("name") or contract_path.name.removesuffix(".app.yaml"))
    namespace = str(doc.get("namespace") or "unknown")
    validator = root / "infra" / "scripts" / "platform" / "validate-app-contract.py"
    bundler = root / "infra" / "scripts" / "platform" / "render-app-bundle.py"
    out_dir = _app_render_dir(root, doc)

    steps: list[dict[str, Any]] = []

    validate_code, validate_stdout, validate_stderr = _run_local_jsonless_command(
        root,
        ["python3", str(validator), str(contract_path)],
    )
    if validate_code == 0:
        steps.append({"name": "Contract validation", "status": "ok", "message": "Contract is valid"})
    else:
        steps.append({
            "name": "Contract validation",
            "status": "error",
            "message": _combined_message(validate_stdout, validate_stderr, "Validation failed"),
        })

    if validate_code == 0:
        out_dir.parent.mkdir(parents=True, exist_ok=True)
        render_code, render_stdout, render_stderr = _run_local_jsonless_command(
            root,
            ["python3", str(bundler), str(contract_path), str(out_dir), *bundle_options(root, contract_path)],
        )
        if render_code == 0:
            rendered_files = sorted(path.name for path in out_dir.iterdir()) if out_dir.exists() else []
            steps.append({
                "name": "Bundle render",
                "status": "ok",
                "message": f"{len(rendered_files)} files rendered",
            })

            kustomize_code, kustomize_stdout, kustomize_stderr = run_kubectl(
                root,
                ["kustomize", str(out_dir)],
            )
            if kustomize_code == 0:
                steps.append({"name": "Kustomize build", "status": "ok", "message": "Build succeeded"})
            else:
                steps.append({
                    "name": "Kustomize build",
                    "status": "error",
                    "message": _combined_message(kustomize_stdout, kustomize_stderr, "Build failed"),
                })
        else:
            steps.append({
                "name": "Bundle render",
                "status": "error",
                "message": _combined_message(render_stdout, render_stderr, "Render failed"),
            })

    version_code, version_stdout, version_stderr = run_kubectl(
        root,
        ["version", "--client=false", "-o", "json"],
        timeout=10,
    )
    if version_code != 0:
        steps.append({
            "name": "Cluster connectivity",
            "status": "warn",
            "message": _combined_message(version_stdout, version_stderr, "Cluster is not reachable"),
        })
    else:
        steps.append({"name": "Cluster connectivity", "status": "ok", "message": "Cluster reachable"})
        status_payload = _direct_app_status(root, contract_path)
        deployments = status_payload.get("deployments", [])
        pods = status_payload.get("pods", [])
        if deployments or pods:
            steps.append({
                "name": "Live resources",
                "status": "ok",
                "message": f"{len(deployments)} deployment(s), {len(pods)} pod(s)",
            })
        else:
            steps.append({
                "name": "Live resources",
                "status": "warn",
                "message": "No live resources found in cluster for this app",
            })

    statuses = {str(step.get("status")) for step in steps}
    if "error" in statuses:
        overall = "error"
    elif "warn" in statuses:
        overall = "warn"
    else:
        overall = "ok"

    return {
        "name": name,
        "namespace": namespace,
        "contract": str(contract_path.resolve()),
        "rendered": str(out_dir),
        "overallStatus": overall,
        "steps": steps,
    }


def _direct_app_diff(root: Path, contract_path: Path) -> dict[str, Any]:
    doc = _load_yaml(contract_path)
    name = str(doc.get("name") or contract_path.name.removesuffix(".app.yaml"))
    namespace = str(doc.get("namespace") or "unknown")
    validator = root / "infra" / "scripts" / "platform" / "validate-app-contract.py"
    bundler = root / "infra" / "scripts" / "platform" / "render-app-bundle.py"
    out_dir = _app_render_dir(root, doc)

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "contract": str(contract_path.resolve()),
        "rendered": str(out_dir),
        "warnings": [],
        "hasChanges": False,
        "diff": "",
    }

    validate_code, validate_stdout, validate_stderr = _run_local_jsonless_command(
        root,
        ["python3", str(validator), str(contract_path)],
    )
    if validate_code != 0:
        payload["warnings"] = [_combined_message(validate_stdout, validate_stderr, "Validation failed")]
        return payload

    render_code, render_stdout, render_stderr = _run_local_jsonless_command(
        root,
        ["python3", str(bundler), str(contract_path), str(out_dir), *bundle_options(root, contract_path)],
    )
    if render_code != 0:
        payload["warnings"] = [_combined_message(render_stdout, render_stderr, "Render failed")]
        return payload

    version_code, version_stdout, version_stderr = run_kubectl(
        root,
        ["version", "--client=false", "-o", "json"],
        timeout=10,
    )
    if version_code != 0:
        payload["warnings"] = [_combined_message(version_stdout, version_stderr, "Cluster is not reachable")]
        return payload

    diff_code, diff_stdout, diff_stderr = run_kubectl(
        root,
        ["diff", "-k", str(out_dir)],
    )
    diff_output = _combined_message(diff_stdout, diff_stderr, "")
    payload["diff"] = diff_output

    if diff_code == 0:
        payload["hasChanges"] = False
        return payload

    if diff_code == 1:
        payload["hasChanges"] = True
        return payload

    payload["warnings"] = [diff_output or "kubectl diff failed"]
    return payload


def app_doctor_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _direct_app_doctor(root, contract_path)


def app_diff_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _direct_app_diff(root, contract_path)


def _parse_cpu_millicores(value: str) -> float:
    if value.endswith("m"):
        return float(value[:-1])
    if value.endswith("n"):
        return float(value[:-1]) / 1_000_000
    return float(value) * 1000


def _parse_memory_mi(value: str) -> float:
    if value.endswith("Mi"):
        return float(value[:-2])
    if value.endswith("Gi"):
        return float(value[:-2]) * 1024
    if value.endswith("Ki"):
        return float(value[:-2]) / 1024
    if value.endswith("M"):
        return float(value[:-1]) * 1000000 / (1024 * 1024)
    if value.endswith("G"):
        return float(value[:-1]) * 1000000000 / (1024 * 1024)
    return float(value) / (1024 * 1024)


def _format_app_uptime(start_time: str) -> str | None:
    try:
        started = datetime.fromisoformat(start_time.replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return None

    delta = datetime.now(timezone.utc) - started
    days = delta.days
    hours = delta.seconds // 3600

    if days > 0:
        return f"{days}d {hours}h"
    if hours > 0:
        return f"{hours}h {(delta.seconds % 3600) // 60}m"
    return f"{delta.seconds // 60}m"


def _direct_app_metrics(root: Path, contract_path: Path) -> dict[str, Any]:
    doc = _load_yaml(contract_path)
    name = str(doc.get("name") or contract_path.name.removesuffix(".app.yaml"))
    namespace = str(doc.get("namespace") or "unknown")
    label = f"app.kubernetes.io/name={name}"

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "warnings": [],
        "pods": [],
        "totals": {"cpu": "0m", "memory": "0Mi"},
        "resources": {"requests": {}, "limits": {}},
        "restarts": 0,
        "uptime": None,
    }

    if namespace == "unknown":
        payload["warnings"].append("app namespace is not defined in contract")
        return payload

    returncode, stdout, stderr = run_kubectl(
        root,
        ["-n", namespace, "top", "pods", "-l", label, "--no-headers"],
    )

    if returncode == 0 and stdout.strip():
        total_cpu = 0.0
        total_mem = 0.0

        for line in stdout.strip().splitlines():
            parts = line.split()
            if len(parts) < 3:
                continue

            pod_name = parts[0]
            cpu_str = parts[1]
            mem_str = parts[2]

            try:
                cpu_val = _parse_cpu_millicores(cpu_str)
                mem_val = _parse_memory_mi(mem_str)
            except (TypeError, ValueError) as exc:
                payload["warnings"].append(f"kubectl top parse: {exc}")
                continue

            total_cpu += cpu_val
            total_mem += mem_val
            payload["pods"].append({
                "name": pod_name,
                "cpu": cpu_str,
                "memory": mem_str,
            })

        payload["totals"] = {
            "cpu": f"{int(total_cpu)}m",
            "memory": f"{int(total_mem)}Mi",
        }
    else:
        msg = stderr.strip() or stdout.strip() or "metrics-server may not be available"
        payload["warnings"].append(f"kubectl top: {msg}")

    pods_result, pods_error = shared_kubectl_json(
        root,
        ["-n", namespace, "get", "pods", "-l", label, "-o", "json"],
    )
    if pods_error:
        payload["warnings"].append(f"pods: {pods_error}")
    else:
        oldest_start: str | None = None
        total_restarts = 0

        for item in (pods_result or {}).get("items", []):
            if not isinstance(item, dict):
                continue
            status_obj = item.get("status") if isinstance(item.get("status"), dict) else {}
            statuses = status_obj.get("containerStatuses") or []
            total_restarts += sum(
                int(status.get("restartCount", 0) or 0)
                for status in statuses
                if isinstance(status, dict)
            )

            start_time = status_obj.get("startTime")
            if isinstance(start_time, str) and start_time:
                if oldest_start is None or start_time < oldest_start:
                    oldest_start = start_time

        payload["restarts"] = total_restarts
        if oldest_start:
            payload["uptime"] = _format_app_uptime(oldest_start)

    deploy_result, deploy_error = shared_kubectl_json(
        root,
        ["-n", namespace, "get", "deploy", "-l", label, "-o", "json"],
    )
    if deploy_error:
        payload["warnings"].append(f"deployment: {deploy_error}")
    else:
        for item in (deploy_result or {}).get("items", []):
            if not isinstance(item, dict):
                continue
            spec = item.get("spec") if isinstance(item.get("spec"), dict) else {}
            template = spec.get("template") if isinstance(spec.get("template"), dict) else {}
            pod_spec = template.get("spec") if isinstance(template.get("spec"), dict) else {}
            containers = pod_spec.get("containers") or []
            if not containers or not isinstance(containers[0], dict):
                continue
            resources = containers[0].get("resources")
            if not isinstance(resources, dict):
                resources = {}
            payload["resources"] = {
                "requests": resources.get("requests", {}),
                "limits": resources.get("limits", {}),
            }
            break

    return payload


def app_metrics_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    return _direct_app_metrics(root, contract_path)
