from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

import yaml

from ._runtime import shell_env
from .k8s_runtime import run_kubectl, try_kubectl_json
from .contract_registry import get_contract_record, list_contract_records, materialize_contract_record, registry_enabled
from .project_contract import find_project_contract


def _examples_dir(root: Path) -> Path:
    return root / "infra" / "platform-contract" / "examples"


def _load_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"project contract must be a YAML object: {path}")
    return data


def list_project_contracts(root: Path) -> list[tuple[str, Path]]:
    projects: list[tuple[str, Path]] = []

    if registry_enabled():
        for record in list_contract_records("project"):
            name = str(record["name"])
            path = materialize_contract_record(root, record)
            projects.append((name, path))
        return projects

    for path in sorted(_examples_dir(root).glob("*.project.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        name = str(data.get("name") or path.name.removesuffix(".project.yaml"))
        projects.append((name, path))
    return projects

def _resolve_project_namespace(doc: dict[str, Any]) -> str:
    namespace = doc.get("namespace")
    if isinstance(namespace, dict) and namespace.get("name"):
        return str(namespace["name"])
    scope = str(doc.get("scope") or "project")
    name = str(doc.get("name") or "unknown")
    return f"platform-{name}" if scope == "platform" else f"project-{name}"


def _app_contract_exists(app_name: str) -> bool:
    if not app_name:
        return False
    if registry_enabled():
        return get_contract_record("app", app_name) is not None
    return True

def _project_app_names_from_contract(project_path: Path, doc: dict[str, Any]) -> list[str]:
    names: list[str] = []

    for app_entry in doc.get("apps") or []:
        if not isinstance(app_entry, dict):
            continue

        if isinstance(app_entry.get("name"), str):
            app_name = app_entry["name"]
            if _app_contract_exists(app_name):
                names.append(app_name)
            continue

        ref = app_entry.get("ref")
        if not isinstance(ref, str) or not ref:
            continue

        ref_path = Path(ref)
        candidates = [ref_path]
        if not ref_path.is_absolute():
            candidates.extend([
                project_path.parent / ref_path,
                project_path.parents[2] / ref_path if len(project_path.parents) > 2 else project_path.parent / ref_path,
            ])

        resolved = next((candidate for candidate in candidates if candidate.exists()), None)
        if resolved is None:
            app_name = Path(ref).name.removesuffix(".app.yaml").removesuffix(".app")
            if _app_contract_exists(app_name):
                names.append(app_name)
            continue

        try:
            app_doc = yaml.safe_load(resolved.read_text(encoding="utf-8"))
        except Exception:
            app_name = resolved.stem.removesuffix(".app")
            if _app_contract_exists(app_name):
                names.append(app_name)
            continue

        app_name = (
            app_doc["name"]
            if isinstance(app_doc, dict) and isinstance(app_doc.get("name"), str)
            else resolved.stem.removesuffix(".app")
        )

        if _app_contract_exists(app_name):
            names.append(app_name)

    return names

def _project_status_fallback(doc: dict[str, Any], project_path: Path) -> dict[str, Any]:
    return {
        "name": doc.get("name"),
        "namespace": _resolve_project_namespace(doc),
        "scope": doc.get("scope", "project"),
        "contract": str(project_path.resolve()),
        "apps": _project_app_names_from_contract(project_path, doc),
        "warnings": ["Live project status is not available"],
        "deployments": [],
        "pods": [],
        "services": [],
        "ingresses": [],
        "pvcs": [],
        "status": "unknown",
    }


def _summarize_project_status(deployments: list[dict[str, Any]], pods: list[dict[str, Any]]) -> str:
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


def _map_project_deployments(doc: dict[str, Any]) -> list[dict[str, Any]]:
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


def _map_project_pods(doc: dict[str, Any]) -> list[dict[str, Any]]:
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


def _map_project_services(doc: dict[str, Any]) -> list[dict[str, Any]]:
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


def _map_project_ingresses(doc: dict[str, Any]) -> list[dict[str, Any]]:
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


def _map_project_pvcs(doc: dict[str, Any]) -> list[dict[str, Any]]:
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


def _direct_project_status(root: Path, project_path: Path) -> dict[str, Any]:
    doc = _load_yaml(project_path)
    name = str(doc.get("name") or project_path.name.removesuffix(".project.yaml"))
    namespace = _resolve_project_namespace(doc)

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "scope": doc.get("scope", "project"),
        "contract": str(project_path.resolve()),
        "apps": _project_app_names_from_contract(project_path, doc),
        "warnings": [],
        "deployments": [],
        "pods": [],
        "services": [],
        "ingresses": [],
        "pvcs": [],
        "status": "unknown",
    }

    result, error = try_kubectl_json(
        root,
        ["-n", namespace, "get", "deploy,pods,svc,ingress,pvc", "-o", "json"],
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

        payload["deployments"] = _map_project_deployments(grouped["Deployment"])
        payload["pods"] = _map_project_pods(grouped["Pod"])
        payload["services"] = _map_project_services(grouped["Service"])
        payload["ingresses"] = _map_project_ingresses(grouped["Ingress"])
        payload["pvcs"] = _map_project_pvcs(grouped["PersistentVolumeClaim"])

    payload["status"] = _summarize_project_status(payload["deployments"], payload["pods"])
    return payload


def _map_project_events(doc: dict[str, Any]) -> list[dict[str, Any]]:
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


def _direct_project_events(root: Path, project_path: Path) -> dict[str, Any]:
    doc = _load_yaml(project_path)
    name = str(doc.get("name") or project_path.name.removesuffix(".project.yaml"))
    namespace = _resolve_project_namespace(doc)

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "warnings": [],
        "events": [],
    }

    result, error = try_kubectl_json(
        root,
        ["-n", namespace, "get", "events", "--sort-by=.lastTimestamp", "-o", "json"],
    )
    if error:
        payload["warnings"].append(error)
        return payload

    payload["events"] = _map_project_events(result or {})
    return payload


def _direct_project_info(root: Path, project_path: Path) -> dict[str, Any]:
    doc = _load_yaml(project_path)

    try:
        status_payload = _direct_project_status(root, project_path)
    except Exception as exc:
        status_payload = _project_status_fallback(doc, project_path)
        status_payload["warnings"] = [f"Unable to resolve live project status directly: {exc}"]

    warnings = status_payload.get("warnings", [])
    if not isinstance(warnings, list):
        warnings = [str(warnings)]

    services_cfg = doc.get("services") if isinstance(doc.get("services"), dict) else {}

    return {
        "name": doc.get("name"),
        "displayName": doc.get("displayName"),
        "description": doc.get("description"),
        "namespace": _resolve_project_namespace(doc),
        "scope": doc.get("scope", "project"),
        "contract": str(project_path.resolve()),
        "apps": _project_app_names_from_contract(project_path, doc),
        "services": {
            svc: cfg.get("mode", "none")
            for svc, cfg in services_cfg.items()
            if isinstance(cfg, dict)
        },
        "quotas": doc.get("quotas"),
        "telemetry": doc.get("telemetry"),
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


def _contract_project_list(root: Path) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for name, path in list_project_contracts(root):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        namespace = data.get("namespace") or {}
        namespace_name = namespace.get("name") if isinstance(namespace, dict) else None
        items.append(
            {
                "name": namespace_name or name,
                "scope": data.get("scope", "project"),
                "projectName": name,
                "creationTimestamp": None,
                "warnings": [],
            }
        )
    items.sort(key=lambda item: str(item.get("name") or ""))
    return {"items": items}


def _direct_project_list(root: Path) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "items": [],
        "warnings": [],
    }

    result, error = try_kubectl_json(
        root,
        ["get", "namespaces", "-l", "platform.scope", "-o", "json"],
    )

    if error:
        payload["warnings"].append(error)
        return payload

    for item in (result or {}).get("items", []):
        if not isinstance(item, dict):
            continue

        metadata = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
        labels = metadata.get("labels") if isinstance(metadata.get("labels"), dict) else {}

        payload["items"].append({
            "name": metadata.get("name"),
            "scope": labels.get("platform.scope"),
            "projectName": labels.get("project.name"),
            "creationTimestamp": metadata.get("creationTimestamp"),
        })

    payload["items"].sort(key=lambda entry: str(entry.get("name") or ""))
    return payload


def list_projects_json(root: Path) -> dict[str, Any]:
    contract_payload = _contract_project_list(root)
    contract_items = contract_payload.get("items") if isinstance(contract_payload, dict) else []
    
    # Map contract projects by their project name
    project_map = {item["projectName"]: item for item in contract_items}

    warnings: list[str] = []
    try:
        runtime_payload = _direct_project_list(root)
        runtime_items = runtime_payload.get("items") if isinstance(runtime_payload, dict) else []
        raw_warnings = runtime_payload.get("warnings") if isinstance(runtime_payload, dict) else []
        if isinstance(raw_warnings, list):
            warnings.extend(str(item) for item in raw_warnings)
            
        # Merge live k3s data into contract-defined projects only.
        # Live namespaces are enrichment, not source-of-truth project definitions.
        # App namespaces such as ghost-registry/ghost-deployments must never
        # become project cards unless a matching .project.yaml contract exists.
        for runtime_item in runtime_items:
            proj_name = runtime_item.get("projectName")
            if proj_name and proj_name in project_map:
                project_map[proj_name]["creationTimestamp"] = runtime_item.get("creationTimestamp")
                project_map[proj_name]["scope"] = runtime_item.get("scope") or project_map[proj_name]["scope"]
                project_map[proj_name]["liveNamespace"] = runtime_item.get("name")
                
    except Exception as exc:
        warnings.append(f"Unable to resolve live project list directly: {exc}")
        
    merged_items = list(project_map.values())
    merged_items.sort(key=lambda item: str(item.get("name") or ""))

    return {"items": merged_items, "warnings": warnings}


def project_info_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _direct_project_info(root, project_path)


def project_status_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _direct_project_status(root, project_path)


def project_events_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _direct_project_events(root, project_path)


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


def _project_render_dir(root: Path, doc: dict[str, Any]) -> Path:
    return root / ".paas" / "rendered" / f"project-{doc['name']}"


def _direct_project_doctor(root: Path, project_path: Path) -> dict[str, Any]:
    doc = _load_yaml(project_path)
    name = str(doc.get("name") or project_path.name.removesuffix(".project.yaml"))
    namespace = _resolve_project_namespace(doc)
    validator = root / "infra" / "scripts" / "platform" / "validate-project-contract.py"
    bundler = root / "infra" / "scripts" / "platform" / "render-project-bundle.py"
    out_dir = _project_render_dir(root, doc)

    steps: list[dict[str, Any]] = []

    validate_code, validate_stdout, validate_stderr = _run_local_jsonless_command(
        root,
        ["python3", str(validator), str(project_path)],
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
            ["python3", str(bundler), str(project_path), str(out_dir)],
        )
        if render_code == 0:
            steps.append({"name": "Bundle render", "status": "ok", "message": "Render succeeded"})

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
        status_payload = _direct_project_status(root, project_path)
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
                "message": "No live resources found in cluster for this project",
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
        "contract": str(project_path.resolve()),
        "rendered": str(out_dir),
        "overallStatus": overall,
        "steps": steps,
    }


def _direct_project_diff(root: Path, project_path: Path) -> dict[str, Any]:
    doc = _load_yaml(project_path)
    name = str(doc.get("name") or project_path.name.removesuffix(".project.yaml"))
    namespace = _resolve_project_namespace(doc)
    validator = root / "infra" / "scripts" / "platform" / "validate-project-contract.py"
    bundler = root / "infra" / "scripts" / "platform" / "render-project-bundle.py"
    out_dir = _project_render_dir(root, doc)

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "contract": str(project_path.resolve()),
        "rendered": str(out_dir),
        "warnings": [],
        "hasChanges": False,
        "diff": "",
    }

    validate_code, validate_stdout, validate_stderr = _run_local_jsonless_command(
        root,
        ["python3", str(validator), str(project_path)],
    )
    if validate_code != 0:
        payload["warnings"] = [_combined_message(validate_stdout, validate_stderr, "Validation failed")]
        return payload

    out_dir.parent.mkdir(parents=True, exist_ok=True)
    render_code, render_stdout, render_stderr = _run_local_jsonless_command(
        root,
        ["python3", str(bundler), str(project_path), str(out_dir)],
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


def project_doctor_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _direct_project_doctor(root, project_path)


def project_diff_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _direct_project_diff(root, project_path)
