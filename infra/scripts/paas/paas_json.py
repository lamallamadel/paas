#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from datetime import datetime, timezone
from typing import Any

import yaml

sys.path.append(str(Path(__file__).resolve().parents[1] / "platform"))
from service_requirements import connected_services  # noqa: E402


EXIT_OK = 0
EXIT_ERROR = 1
EXIT_WARN = 2


NO_CLUSTER = "No cluster selected, set KUBECONFIG to its kubeconfig file"


def shell_env(kubeconfig: str | None = None) -> dict[str, str]:
    env = dict(os.environ)
    home = env.get("HOME", "/home/ubuntu")
    env["PATH"] = f"{home}/bin:{env.get('PATH', '')}"
    if kubeconfig:
        env["KUBECONFIG"] = kubeconfig
    elif not (env.get("KUBECONFIG") or env.get("KUBERNETES_SERVICE_HOST")
              or env.get("PAAS_K8S_AUTH_MODE") == "incluster"):
        # Without a value, kubectl would silently use the personal configuration.
        env["KUBECONFIG"] = os.devnull
    return env


def auth_label(kubeconfig_path: str | None) -> str:
    return kubeconfig_path if kubeconfig_path else "in-cluster/default auth"


def clean_kubectl_message(raw: str) -> str:
    lines = [line.strip() for line in raw.splitlines() if line.strip()]
    if not lines:
        return "kubectl command failed"
    filtered = [line for line in lines if "memcache.go" not in line]
    useful = filtered or lines
    return useful[-1]


def run(
    args: list[str],
    *,
    env: dict[str, str] | None = None,
    cwd: str | None = None,
) -> subprocess.CompletedProcess[str]:
    if (args[0] == "kubectl" and args[1:2] != ["kustomize"]
            and env is not None and env.get("KUBECONFIG") == os.devnull):
        return subprocess.CompletedProcess(args, EXIT_ERROR, "", NO_CLUSTER)
    return subprocess.run(
        args,
        capture_output=True,
        text=True,
        env=env,
        cwd=cwd,
        check=False,
    )


def print_json(payload: dict[str, Any]) -> None:
    print(json.dumps(payload, indent=2))


def app_url(host: str | None) -> str | None:
    scheme = "https" if os.environ.get("PAAS_TLS_ISSUER") else "http"
    return f"{scheme}://{host}" if host else None


def load_contract(path: str) -> tuple[dict[str, Any], Path]:
    contract_path = Path(path).resolve()
    doc = yaml.safe_load(contract_path.read_text())
    if not isinstance(doc, dict):
        raise SystemExit(f"Invalid contract: {contract_path}")
    return doc, contract_path


def detect_profile(doc: dict[str, Any]) -> str:
    mounts = doc.get("extraVolumeMounts") or []
    if isinstance(mounts, list):
        for mount in mounts:
            if isinstance(mount, dict) and mount.get("mountPath") == "/var/cache/nginx":
                return "nginx"
    return "default"


def kubeconfig_state(kubeconfig_path: str | None) -> tuple[bool, list[str]]:
    if kubeconfig_path and kubeconfig_path != os.devnull and not Path(kubeconfig_path).is_file():
        return False, [f"kubeconfig not found: {kubeconfig_path}"]

    probe = run(["kubectl", "cluster-info"], env=shell_env(kubeconfig_path))
    if probe.returncode != 0:
        message = clean_kubectl_message(probe.stderr.strip() or probe.stdout.strip() or "cannot reach cluster")
        return False, [f"cluster unreachable with {auth_label(kubeconfig_path)}: {message}"]

    return True, []


def summarize_status(deployments: list[dict[str, Any]], pods: list[dict[str, Any]]) -> str:
    if any(pod["phase"] in {"Failed", "CrashLoopBackOff"} for pod in pods):
        return "error"

    if deployments:
        any_ready = any(d["readyReplicas"] > 0 for d in deployments)
        any_unready = any(d["readyReplicas"] < d["replicas"] for d in deployments)
        if any_ready and not any_unready:
            return "running"
        if any_ready or any_unready:
            return "pending"

    if pods:
        if all(pod["readyContainers"] == pod["totalContainers"] and pod["phase"] == "Running" for pod in pods):
            return "running"
        return "pending"

    return "unknown"


def kubectl_json(
    kubeconfig_path: str | None,
    args: list[str],
) -> tuple[dict[str, Any] | None, str | None]:
    cmd = ["kubectl", *args, "-o", "json"]
    completed = run(cmd, env=shell_env(kubeconfig_path))
    if completed.returncode != 0:
        message = clean_kubectl_message(completed.stderr.strip() or completed.stdout.strip() or "kubectl command failed")
        return None, message
    return json.loads(completed.stdout or "{}"), None


def map_deployments(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        spec = item.get("spec", {})
        status = item.get("status", {})
        template = spec.get("template", {})
        containers = template.get("spec", {}).get("containers", [])
        items.append(
            {
                "name": item.get("metadata", {}).get("name"),
                "namespace": item.get("metadata", {}).get("namespace"),
                "replicas": spec.get("replicas", 0) or 0,
                "readyReplicas": status.get("readyReplicas", 0) or 0,
                "availableReplicas": status.get("availableReplicas", 0) or 0,
                "updatedReplicas": status.get("updatedReplicas", 0) or 0,
                "image": containers[0].get("image") if containers else None,
                "observedGeneration": status.get("observedGeneration"),
            }
        )
    return items


def map_pods(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        statuses = item.get("status", {}).get("containerStatuses") or []
        ready = sum(1 for status in statuses if status.get("ready"))
        restart_count = sum(int(status.get("restartCount", 0) or 0) for status in statuses)
        waiting_reason = next(
            (
                status.get("state", {}).get("waiting", {}).get("reason")
                for status in statuses
                if status.get("state", {}).get("waiting", {}).get("reason")
            ),
            None,
        )
        items.append(
            {
                "name": item.get("metadata", {}).get("name"),
                "phase": item.get("status", {}).get("phase"),
                "readyContainers": ready,
                "totalContainers": len(statuses),
                "restartCount": restart_count,
                "nodeName": item.get("spec", {}).get("nodeName"),
                "waitingReason": waiting_reason,
            }
        )
    return items


def map_services(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        ports = []
        for port in item.get("spec", {}).get("ports") or []:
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
                "name": item.get("metadata", {}).get("name"),
                "type": item.get("spec", {}).get("type"),
                "clusterIP": item.get("spec", {}).get("clusterIP"),
                "ports": ports,
            }
        )
    return items


def map_ingresses(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        rules = item.get("spec", {}).get("rules") or []
        items.append(
            {
                "name": item.get("metadata", {}).get("name"),
                "className": item.get("spec", {}).get("ingressClassName"),
                "hosts": [rule.get("host") for rule in rules if rule.get("host")],
            }
        )
    return items


def map_pvcs(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        items.append(
            {
                "name": item.get("metadata", {}).get("name"),
                "status": item.get("status", {}).get("phase"),
                "storageClassName": item.get("spec", {}).get("storageClassName"),
                "accessModes": item.get("status", {}).get("accessModes") or item.get("spec", {}).get("accessModes") or [],
                "capacity": (item.get("status", {}).get("capacity") or {}).get("storage"),
            }
        )
    return items


def map_events(doc: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for item in doc.get("items", []):
        involved = item.get("involvedObject") or {}
        items.append(
            {
                "type": item.get("type"),
                "reason": item.get("reason"),
                "message": item.get("message"),
                "count": item.get("count", 1),
                "lastTimestamp": item.get("lastTimestamp")
                or item.get("eventTime")
                or item.get("metadata", {}).get("creationTimestamp"),
                "involvedObject": {
                    "kind": involved.get("kind"),
                    "name": involved.get("name"),
                },
            }
        )
    return items


def build_status(app_path: str, kubeconfig_path: str | None) -> tuple[dict[str, Any], int]:
    doc, contract_path = load_contract(app_path)
    name = doc["name"]
    namespace = doc["namespace"]
    host = (doc.get("ingress") or {}).get("host")

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "host": host,
        "contract": str(contract_path),
        "warnings": [],
        "deployments": [],
        "pods": [],
        "services": [],
        "ingresses": [],
        "pvcs": [],
        "status": "unknown",
    }

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        return payload, EXIT_WARN

    label = f"app.kubernetes.io/name={name}"
    
    result, error = kubectl_json(kubeconfig_path, ["-n", namespace, "get", "deploy,pods,svc,ingress,pvc", "-l", label])
    
    if error:
        payload["warnings"].append(f"resources: {error}")
    else:
        grouped = {
            "Deployment": {"items": []},
            "Pod": {"items": []},
            "Service": {"items": []},
            "Ingress": {"items": []},
            "PersistentVolumeClaim": {"items": []},
        }
        for item in (result or {}).get("items", []):
            kind = item.get("kind")
            if kind in grouped:
                grouped[kind]["items"].append(item)

        payload["deployments"] = map_deployments(grouped["Deployment"])
        payload["pods"] = map_pods(grouped["Pod"])
        payload["services"] = map_services(grouped["Service"])
        payload["ingresses"] = map_ingresses(grouped["Ingress"])
        payload["pvcs"] = map_pvcs(grouped["PersistentVolumeClaim"])

    payload["status"] = summarize_status(payload["deployments"], payload["pods"])
    exit_code = EXIT_WARN if payload["warnings"] else EXIT_OK
    return payload, exit_code


def command_ps(kubeconfig_path: str | None) -> int:
    payload: dict[str, Any] = {
        "items": [],
        "warnings": [],
        "source": "cluster",
    }

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        print_json(payload)
        return EXIT_WARN

    doc, error = kubectl_json(
        kubeconfig_path,
        [
            "get",
            "deploy",
            "-A",
            "-l",
            "app.kubernetes.io/managed-by=kustomize",
        ],
    )
    if error:
        payload["warnings"] = [error]
        print_json(payload)
        return EXIT_WARN

    items = []
    for item in map_deployments(doc or {}):
        items.append(
            {
                **item,
                "status": summarize_status([item], []),
            }
        )
    payload["items"] = sorted(items, key=lambda entry: (entry["namespace"] or "", entry["name"] or ""))
    print_json(payload)
    return EXIT_OK


def command_info(app_path: str, kubeconfig_path: str | None) -> int:
    doc, contract_path = load_contract(app_path)
    status_payload, status_code = build_status(app_path, kubeconfig_path)
    host = (doc.get("ingress") or {}).get("host")
    result = {
        "name": doc["name"],
        "namespace": doc["namespace"],
        "image": doc["image"],
        "replicas": doc.get("replicas", 1),
        "port": doc.get("port"),
        "host": host,
        "url": app_url(host),
        "profile": detect_profile(doc),
        "contract": str(contract_path),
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
        "warnings": status_payload.get("warnings", []),
        "status": status_payload.get("status", "unknown"),
        "live": {
            "deployments": status_payload.get("deployments", []),
            "pods": status_payload.get("pods", []),
            "services": status_payload.get("services", []),
            "ingresses": status_payload.get("ingresses", []),
            "pvcs": status_payload.get("pvcs", []),
        },
    }
    print_json(result)
    return status_code


def command_status(app_path: str, kubeconfig_path: str | None) -> int:
    payload, code = build_status(app_path, kubeconfig_path)
    print_json(payload)
    return code


def command_events(app_path: str, kubeconfig_path: str | None) -> int:
    doc, _ = load_contract(app_path)
    namespace = doc["namespace"]
    payload = {
        "name": doc["name"],
        "namespace": namespace,
        "warnings": [],
        "events": [],
    }

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        print_json(payload)
        return EXIT_WARN

    result, error = kubectl_json(
        kubeconfig_path,
        ["-n", namespace, "get", "events", "--sort-by=.lastTimestamp"],
    )
    if error:
        payload["warnings"] = [error]
        print_json(payload)
        return EXIT_WARN

    payload["events"] = map_events(result or {})
    print_json(payload)
    return EXIT_OK


def command_doctor(app_path: str, kubeconfig_path: str | None, root_dir: str) -> int:
    doc, contract_path = load_contract(app_path)
    root = Path(root_dir).resolve()
    validator = root / "infra/scripts/platform/validate-app-contract.py"
    bundler = root / "infra/scripts/platform/render-app-bundle.py"
    out_dir = root / ".paas/rendered" / doc["name"]

    steps: list[dict[str, Any]] = []

    validate_run = run(["python3", str(validator), str(contract_path)], env=shell_env())
    if validate_run.returncode == 0:
        steps.append({"name": "Contract validation", "status": "ok", "message": "Contract is valid"})
    else:
        steps.append(
            {
                "name": "Contract validation",
                "status": "error",
                "message": (validate_run.stderr.strip() or validate_run.stdout.strip() or "Validation failed"),
            }
        )

    if validate_run.returncode == 0:
        out_dir.parent.mkdir(parents=True, exist_ok=True)
        render_run = run(["python3", str(bundler), str(contract_path), str(out_dir)], env=shell_env())
        if render_run.returncode == 0:
            rendered_files = sorted(path.name for path in out_dir.iterdir()) if out_dir.exists() else []
            steps.append(
                {
                    "name": "Bundle render",
                    "status": "ok",
                    "message": f"{len(rendered_files)} files rendered",
                }
            )
            kustomize = run(["kubectl", "kustomize", str(out_dir)], env=shell_env())
            if kustomize.returncode == 0:
                steps.append({"name": "Kustomize build", "status": "ok", "message": "Build succeeded"})
            else:
                steps.append(
                    {
                        "name": "Kustomize build",
                        "status": "error",
                        "message": (kustomize.stderr.strip() or kustomize.stdout.strip() or "Build failed"),
                    }
                )
        else:
            steps.append(
                {
                    "name": "Bundle render",
                    "status": "error",
                    "message": (render_run.stderr.strip() or render_run.stdout.strip() or "Render failed"),
                }
            )

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        steps.append({"name": "Cluster connectivity", "status": "warn", "message": "; ".join(warnings)})
    else:
        steps.append({"name": "Cluster connectivity", "status": "ok", "message": f"Cluster reachable via {auth_label(kubeconfig_path)}"})
        status_payload, _ = build_status(app_path, kubeconfig_path)
        if status_payload["deployments"] or status_payload["pods"]:
            steps.append(
                {
                    "name": "Live resources",
                    "status": "ok",
                    "message": f"{len(status_payload['deployments'])} deployment(s), {len(status_payload['pods'])} pod(s)",
                }
            )
        else:
            steps.append(
                {
                    "name": "Live resources",
                    "status": "warn",
                    "message": "No live resources found in cluster for this app",
                }
            )

    statuses = {step["status"] for step in steps}
    if "error" in statuses:
        overall = "error"
        exit_code = EXIT_ERROR
    elif "warn" in statuses:
        overall = "warn"
        exit_code = EXIT_WARN
    else:
        overall = "ok"
        exit_code = EXIT_OK

    payload = {
        "name": doc["name"],
        "namespace": doc["namespace"],
        "contract": str(contract_path),
        "rendered": str(out_dir),
        "overallStatus": overall,
        "steps": steps,
    }
    print_json(payload)
    return exit_code


def select_pod(
    kubeconfig_path: str | None,
    namespace: str,
    name: str,
    *,
    prefer_restarted: bool = False,
) -> str | None:
    """Select a pod for the given app, preferring a ready one."""
    env = shell_env(kubeconfig_path)
    label = f"app.kubernetes.io/name={name}"

    if prefer_restarted:
        result = run(
            [
                "kubectl", "-n", namespace, "get", "pods",
                "-l", label,
                "-o", "custom-columns=NAME:.metadata.name,RESTARTS:.status.containerStatuses[0].restartCount",
                "--no-headers",
            ],
            env=env,
        )
        if result.returncode == 0:
            for line in result.stdout.strip().splitlines():
                parts = line.split()
                if len(parts) >= 2:
                    try:
                        if int(parts[1]) > 0:
                            return parts[0]
                    except ValueError:
                        pass

    # Try to find a ready pod
    result = run(
        [
            "kubectl", "-n", namespace, "get", "pods",
            "-l", label,
            "-o", "go-template={{range .items}}{{.metadata.name}}|{{if .status.containerStatuses}}{{(index .status.containerStatuses 0).ready}}{{end}}{{\"\n\"}}{{end}}",
        ],
        env=env,
    )
    if result.returncode == 0:
        for line in result.stdout.strip().splitlines():
            parts = line.split("|")
            if len(parts) >= 2 and parts[1] == "true":
                return parts[0]

    # Fallback: any pod
    result = run(
        [
            "kubectl", "-n", namespace, "get", "pods",
            "-l", label,
            "-o", "jsonpath={.items[0].metadata.name}",
        ],
        env=env,
    )
    pod = result.stdout.strip() if result.returncode == 0 else ""
    return pod or None


def maybe_auto_build(app_path: str, kubeconfig_path: str | None, root_dir: str) -> None:
    doc, _ = load_contract(app_path)
    source = doc.get("source") or {}
    source_type = source.get("type", "")
    image_val = doc.get("image", "")

    if source_type in ("git", "local") and image_val in ("<will-be-set-by-build>", ""):
        root = Path(root_dir).resolve()
        build_script = root / "infra/scripts/paas/build.sh"
        if not build_script.exists():
            return

        result = run(
            ["bash", str(build_script), app_path, kubeconfig_path or "", str(root)],
            env=shell_env(kubeconfig_path),
        )
        if result.returncode != 0:
            payload = {
                "success": False,
                "output": (result.stdout.strip() + "\n" + result.stderr.strip()).strip(),
                "phase": "build",
            }
            print_json(payload)
            sys.exit(EXIT_ERROR)


def command_deploy(app_path: str, kubeconfig_path: str | None, root_dir: str) -> int:
    maybe_auto_build(app_path, kubeconfig_path, root_dir)
    doc, contract_path = load_contract(app_path)
    root = Path(root_dir).resolve()
    validator = root / "infra/scripts/platform/validate-app-contract.py"
    bundler = root / "infra/scripts/platform/render-app-bundle.py"
    out_dir = root / ".paas/rendered" / doc["name"]

    payload: dict[str, Any] = {
        "name": doc["name"],
        "namespace": doc["namespace"],
        "success": False,
        "output": "",
    }

    # Validate + render
    validate_run = run(["python3", str(validator), str(contract_path)], env=shell_env())
    if validate_run.returncode != 0:
        payload["output"] = validate_run.stderr.strip() or validate_run.stdout.strip() or "Validation failed"
        print_json(payload)
        return EXIT_ERROR

    out_dir.parent.mkdir(parents=True, exist_ok=True)
    render_run = run(["python3", str(bundler), str(contract_path), str(out_dir)], env=shell_env())
    if render_run.returncode != 0:
        payload["output"] = render_run.stderr.strip() or render_run.stdout.strip() or "Render failed"
        print_json(payload)
        return EXIT_ERROR

    # Kustomize check
    kustomize = run(["kubectl", "kustomize", str(out_dir)], env=shell_env())
    if kustomize.returncode != 0:
        payload["output"] = kustomize.stderr.strip() or "Kustomize build failed"
        print_json(payload)
        return EXIT_ERROR

    needs_script = root / "infra/scripts/platform/service_requirements.py"
    needs_run = run(["python3", str(needs_script), str(contract_path), str(out_dir)], env=shell_env(kubeconfig_path))
    if needs_run.returncode != 0:
        payload["output"] = needs_run.stderr.strip() or "The services of the apps could not be checked"
        print_json(payload)
        return EXIT_ERROR

    # Apply
    apply_run = run(["kubectl", "apply", "-k", str(out_dir)], env=shell_env(kubeconfig_path))
    payload["output"] = (apply_run.stdout.strip() + "\n" + apply_run.stderr.strip()).strip()
    if apply_run.returncode != 0:
        print_json(payload)
        return EXIT_ERROR

    payload["success"] = True
    print_json(payload)
    return EXIT_OK


def command_rm(
    app_path: str, kubeconfig_path: str | None, root_dir: str, *, purge: bool = False
) -> int:
    doc, contract_path = load_contract(app_path)
    root = Path(root_dir).resolve()
    bundler = root / "infra/scripts/platform/render-app-bundle.py"
    out_dir = root / ".paas/rendered" / doc["name"]

    payload: dict[str, Any] = {
        "name": doc["name"],
        "namespace": doc["namespace"],
        "success": False,
        "output": "",
        "purged": False,
    }

    import shutil

    # Without the namespace: the other apps of the project live in it.
    shutil.rmtree(out_dir, ignore_errors=True)
    out_dir.parent.mkdir(parents=True, exist_ok=True)
    render_run = run(
        ["python3", str(bundler), str(contract_path), str(out_dir), "--skip-namespace-resources"], env=shell_env()
    )
    if render_run.returncode != 0:
        payload["output"] = render_run.stderr.strip() or "Render failed"
        print_json(payload)
        return EXIT_ERROR

    delete_run = run(
        ["kubectl", "delete", "-k", str(out_dir), "--ignore-not-found"], env=shell_env(kubeconfig_path)
    )
    combined = "\n".join(p for p in [delete_run.stdout.strip(), delete_run.stderr.strip()] if p)
    shutil.rmtree(out_dir, ignore_errors=True)

    # Keep the contract, or the resources left in the cluster could not be managed anymore.
    if delete_run.returncode != 0:
        payload["output"] = combined or "Delete failed"
        print_json(payload)
        return EXIT_ERROR

    if purge:
        contract_path.unlink(missing_ok=True)
        payload["purged"] = True
        combined += f"\nremoved: {contract_path}"

    payload["output"] = combined
    payload["success"] = True
    print_json(payload)
    return EXIT_OK


def command_restart(app_path: str, kubeconfig_path: str | None) -> int:
    doc, _ = load_contract(app_path)
    name = doc["name"]
    namespace = doc["namespace"]
    env = shell_env(kubeconfig_path)

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "success": False,
        "output": "",
    }

    restart_run = run(
        ["kubectl", "-n", namespace, "rollout", "restart", f"deployment/{name}"],
        env=env,
    )
    if restart_run.returncode != 0:
        payload["output"] = restart_run.stderr.strip() or restart_run.stdout.strip() or "Restart failed"
        print_json(payload)
        return EXIT_ERROR

    status_run = run(
        ["kubectl", "-n", namespace, "rollout", "status", f"deployment/{name}", "--timeout=180s"],
        env=env,
    )
    output = (restart_run.stdout.strip() + "\n" + status_run.stdout.strip()).strip()
    if status_run.returncode != 0:
        output += "\n" + status_run.stderr.strip()
        payload["output"] = output.strip()
        print_json(payload)
        return EXIT_ERROR

    payload["output"] = output
    payload["success"] = True
    print_json(payload)
    return EXIT_OK


def command_refresh(app_path: str, kubeconfig_path: str | None, root_dir: str) -> int:
    maybe_auto_build(app_path, kubeconfig_path, root_dir)
    doc, contract_path = load_contract(app_path)
    root = Path(root_dir).resolve()
    validator = root / "infra/scripts/platform/validate-app-contract.py"
    bundler = root / "infra/scripts/platform/render-app-bundle.py"
    out_dir = root / ".paas/rendered" / doc["name"]
    name = doc["name"]
    namespace = doc["namespace"]
    env = shell_env(kubeconfig_path)

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "success": False,
        "output": "",
    }

    # Validate + render + apply
    validate_run = run(["python3", str(validator), str(contract_path)], env=shell_env())
    if validate_run.returncode != 0:
        payload["output"] = validate_run.stderr.strip() or "Validation failed"
        print_json(payload)
        return EXIT_ERROR

    out_dir.parent.mkdir(parents=True, exist_ok=True)
    render_run = run(["python3", str(bundler), str(contract_path), str(out_dir)], env=shell_env())
    if render_run.returncode != 0:
        payload["output"] = render_run.stderr.strip() or "Render failed"
        print_json(payload)
        return EXIT_ERROR

    kustomize = run(["kubectl", "kustomize", str(out_dir)], env=shell_env())
    if kustomize.returncode != 0:
        payload["output"] = kustomize.stderr.strip() or "Kustomize build failed"
        print_json(payload)
        return EXIT_ERROR

    apply_run = run(["kubectl", "apply", "-k", str(out_dir)], env=env)
    parts = [apply_run.stdout.strip()]
    if apply_run.returncode != 0:
        parts.append(apply_run.stderr.strip())
        payload["output"] = "\n".join(p for p in parts if p).strip()
        print_json(payload)
        return EXIT_ERROR

    # Rollout restart + status
    restart_run = run(
        ["kubectl", "-n", namespace, "rollout", "restart", f"deployment/{name}"],
        env=env,
    )
    parts.append(restart_run.stdout.strip())

    status_run = run(
        ["kubectl", "-n", namespace, "rollout", "status", f"deployment/{name}", "--timeout=180s"],
        env=env,
    )
    parts.append(status_run.stdout.strip())
    if status_run.returncode != 0:
        parts.append(status_run.stderr.strip())
        payload["output"] = "\n".join(p for p in parts if p).strip()
        print_json(payload)
        return EXIT_ERROR

    payload["output"] = "\n".join(p for p in parts if p).strip()
    payload["success"] = True
    print_json(payload)
    return EXIT_OK


def command_create(
    app_name: str,
    root_dir: str,
    *,
    extra_args: list[str] | None = None,
) -> int:
    root = Path(root_dir).resolve()
    paas_sh = root / "infra/scripts/paas/paas.sh"
    args = ["bash", str(paas_sh), "create", app_name, *(extra_args or []), "--output", "json"]
    result = run(args, env=shell_env(), cwd=str(root))

    if result.returncode != 0:
        output = result.stderr.strip() or result.stdout.strip() or "Create failed"
        print(json.dumps({"error": output}), file=sys.stderr)
        return EXIT_ERROR

    try:
        payload = json.loads(result.stdout)
        payload["success"] = True
        print_json(payload)
    except Exception as e:
        print(json.dumps({"error": f"Failed to parse paas.sh output: {e}"}), file=sys.stderr)
        return EXIT_ERROR

    return EXIT_OK


def command_build(app_path: str, kubeconfig_path: str | None, root_dir: str) -> int:
    doc, _ = load_contract(app_path)
    root = Path(root_dir).resolve()
    build_script = root / "infra/scripts/paas/build.sh"

    payload: dict[str, Any] = {
        "name": doc["name"],
        "namespace": doc["namespace"],
        "success": False,
        "output": "",
        "image": None,
    }

    result = run(
        ["bash", str(build_script), app_path, kubeconfig_path or "", str(root)],
        env=shell_env(kubeconfig_path),
    )

    output = (result.stdout.strip() + "\n" + result.stderr.strip()).strip()
    payload["output"] = output

    if result.returncode != 0:
        print_json(payload)
        return EXIT_ERROR

    # Extract image from output
    for line in output.splitlines():
        if "build succeeded:" in line:
            payload["image"] = line.split("build succeeded:", 1)[1].strip()
        elif "pushed:" in line:
            payload["image"] = line.split("pushed:", 1)[1].strip()

    payload["success"] = True
    print_json(payload)
    return EXIT_OK


def command_logs(
    app_path: str,
    kubeconfig_path: str | None,
    *,
    previous: bool = False,
) -> int:
    doc, _ = load_contract(app_path)
    name = doc["name"]
    namespace = doc["namespace"]
    env = shell_env(kubeconfig_path)

    pod_name = select_pod(kubeconfig_path, namespace, name, prefer_restarted=previous)

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "pod": pod_name,
        "container": None,
        "lines": [],
    }

    if not pod_name:
        payload["lines"] = [f"ERROR: no pods found for {name} in {namespace}"]
        print_json(payload)
        return EXIT_ERROR

    # Get container name
    container_run = run(
        ["kubectl", "-n", namespace, "get", "pod", pod_name, "-o", "jsonpath={.spec.containers[0].name}"],
        env=env,
    )
    container_name = container_run.stdout.strip()
    payload["container"] = container_name or None

    if not container_name:
        payload["lines"] = [f"ERROR: no container found in pod {pod_name}"]
        print_json(payload)
        return EXIT_ERROR

    log_args = ["kubectl", "-n", namespace, "logs", pod_name, "-c", container_name, "--tail=200"]
    if previous:
        log_args.append("--previous")

    log_run = run(log_args, env=env)
    if log_run.returncode != 0:
        err = log_run.stderr.strip() or log_run.stdout.strip()
        if previous and "previous terminated container" in (err or "").lower():
            payload["lines"] = [f"ERROR: no previous terminated container found for {name}"]
        else:
            payload["lines"] = [err or "Failed to fetch logs"]
        print_json(payload)
        return EXIT_ERROR

    payload["lines"] = log_run.stdout.splitlines()
    print_json(payload)
    return EXIT_OK


def command_pod(app_path: str, kubeconfig_path: str | None) -> int:
    doc, _ = load_contract(app_path)
    name = doc["name"]
    namespace = doc["namespace"]

    pod_name = select_pod(kubeconfig_path, namespace, name)

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "pod": pod_name,
    }

    if not pod_name:
        print_json(payload)
        return EXIT_ERROR

    print_json(payload)
    return EXIT_OK


def command_describe(app_path: str, kubeconfig_path: str | None) -> int:
    doc, _ = load_contract(app_path)
    name = doc["name"]
    namespace = doc["namespace"]
    env = shell_env(kubeconfig_path)

    pod_name = select_pod(kubeconfig_path, namespace, name)

    payload: dict[str, Any] = {
        "name": name,
        "namespace": namespace,
        "pod": pod_name,
        "description": "",
    }

    if not pod_name:
        payload["description"] = f"no pod found for {name} in {namespace}"
        print_json(payload)
        return EXIT_ERROR

    describe_run = run(
        ["kubectl", "-n", namespace, "describe", "pod", pod_name],
        env=env,
    )
    payload["description"] = describe_run.stdout.strip()
    if describe_run.returncode != 0:
        payload["description"] = describe_run.stderr.strip() or "describe failed"
        print_json(payload)
        return EXIT_ERROR

    print_json(payload)
    return EXIT_OK


def parse_cpu(value: str) -> float:
    """Parse Kubernetes CPU value to millicores."""
    if value.endswith("m"):
        return float(value[:-1])
    if value.endswith("n"):
        return float(value[:-1]) / 1_000_000
    return float(value) * 1000


def parse_memory_mi(value: str) -> float:
    """Parse Kubernetes memory value to MiB."""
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


def command_metrics(app_path: str, kubeconfig_path: str | None) -> int:
    doc, _ = load_contract(app_path)
    name = doc["name"]
    namespace = doc["namespace"]
    env = shell_env(kubeconfig_path)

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

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        print_json(payload)
        return EXIT_WARN

    label = f"app.kubernetes.io/name={name}"

    # kubectl top pods for live CPU/memory
    top_cmd = run(
        ["kubectl", "-n", namespace, "top", "pods", "-l", label, "--no-headers"],
        env=env,
    )
    if top_cmd.returncode == 0 and top_cmd.stdout.strip():
        total_cpu = 0.0
        total_mem = 0.0
        for line in top_cmd.stdout.strip().splitlines():
            parts = line.split()
            if len(parts) >= 3:
                pod_name = parts[0]
                cpu_str = parts[1]
                mem_str = parts[2]
                cpu_val = parse_cpu(cpu_str)
                mem_val = parse_memory_mi(mem_str)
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
        msg = top_cmd.stderr.strip() or "metrics-server may not be available"
        payload["warnings"].append(f"kubectl top: {clean_kubectl_message(msg)}")

    # kubectl get pods for restarts + uptime
    pods_result, pods_error = kubectl_json(
        kubeconfig_path,
        ["-n", namespace, "get", "pods", "-l", label],
    )
    if pods_error:
        payload["warnings"].append(f"pods: {pods_error}")
    elif pods_result:
        oldest_start = None
        total_restarts = 0
        for item in pods_result.get("items", []):
            statuses = item.get("status", {}).get("containerStatuses") or []
            total_restarts += sum(int(s.get("restartCount", 0) or 0) for s in statuses)
            start_time = item.get("status", {}).get("startTime")
            if start_time:
                if oldest_start is None or start_time < oldest_start:
                    oldest_start = start_time
        payload["restarts"] = total_restarts
        if oldest_start:
            try:
                started = datetime.fromisoformat(oldest_start.replace("Z", "+00:00"))
                delta = datetime.now(timezone.utc) - started
                days = delta.days
                hours = delta.seconds // 3600
                if days > 0:
                    payload["uptime"] = f"{days}d {hours}h"
                elif hours > 0:
                    payload["uptime"] = f"{hours}h {(delta.seconds % 3600) // 60}m"
                else:
                    payload["uptime"] = f"{delta.seconds // 60}m"
            except (ValueError, TypeError):
                pass

    # kubectl get deployment for resource requests/limits
    deploy_result, deploy_error = kubectl_json(
        kubeconfig_path,
        ["-n", namespace, "get", "deploy", "-l", label],
    )
    if deploy_error:
        payload["warnings"].append(f"deployment: {deploy_error}")
    elif deploy_result:
        for item in deploy_result.get("items", []):
            containers = (
                item.get("spec", {})
                .get("template", {})
                .get("spec", {})
                .get("containers", [])
            )
            if containers:
                res = containers[0].get("resources", {})
                payload["resources"] = {
                    "requests": res.get("requests", {}),
                    "limits": res.get("limits", {}),
                }
                break

    exit_code = EXIT_WARN if payload["warnings"] else EXIT_OK
    print_json(payload)
    return exit_code


def command_health(app_path: str, kubeconfig_path: str | None) -> int:
    doc, _ = load_contract(app_path)
    name = doc["name"]
    namespace = doc["namespace"]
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

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        print_json(payload)
        return EXIT_WARN

    label = f"app.kubernetes.io/name={name}"

    pods_result, pods_error = kubectl_json(
        kubeconfig_path,
        ["-n", namespace, "get", "pods", "-l", label],
    )
    if pods_error:
        payload["warnings"].append(f"pods: {pods_error}")
        print_json(payload)
        return EXIT_WARN

    all_ready = True
    any_pod = False
    for item in (pods_result or {}).get("items", []):
        any_pod = True
        pod_name = item.get("metadata", {}).get("name", "")
        phase = item.get("status", {}).get("phase", "Unknown")
        conditions = item.get("status", {}).get("conditions", [])

        ready_cond = next(
            (c for c in conditions if c.get("type") == "Ready"),
            None,
        )
        containers_ready_cond = next(
            (c for c in conditions if c.get("type") == "ContainersReady"),
            None,
        )

        is_ready = ready_cond and ready_cond.get("status") == "True"
        if not is_ready:
            all_ready = False

        payload["podConditions"].append({
            "pod": pod_name,
            "phase": phase,
            "ready": bool(is_ready),
            "containersReady": bool(
                containers_ready_cond
                and containers_ready_cond.get("status") == "True"
            ),
            "message": ready_cond.get("message") if ready_cond else None,
        })

        # Extract probe config from first container spec
        containers = (
            item.get("spec", {}).get("containers", [])
        )
        if containers and payload["probes"]["readiness"] is None:
            c = containers[0]
            rp = c.get("readinessProbe")
            lp = c.get("livenessProbe")
            if rp:
                http_get = rp.get("httpGet", {})
                payload["probes"]["readiness"] = {
                    "path": http_get.get("path"),
                    "port": http_get.get("port"),
                    "periodSeconds": rp.get("periodSeconds"),
                }
            if lp:
                http_get = lp.get("httpGet", {})
                payload["probes"]["liveness"] = {
                    "path": http_get.get("path"),
                    "port": http_get.get("port"),
                    "periodSeconds": lp.get("periodSeconds"),
                }

    payload["healthy"] = all_ready and any_pod
    exit_code = EXIT_OK if payload["healthy"] else EXIT_WARN
    print_json(payload)
    return exit_code


def command_url(app_path: str) -> int:
    doc, _ = load_contract(app_path)
    host = (doc.get("ingress") or {}).get("host")

    payload: dict[str, Any] = {
        "name": doc["name"],
        "url": app_url(host),
    }

    if not host:
        print_json(payload)
        return EXIT_ERROR

    print_json(payload)
    return EXIT_OK


def command_diff(app_path: str, kubeconfig_path: str | None, root_dir: str) -> int:
    doc, contract_path = load_contract(app_path)
    root = Path(root_dir).resolve()
    validator = root / "infra/scripts/platform/validate-app-contract.py"
    bundler = root / "infra/scripts/platform/render-app-bundle.py"
    out_dir = root / ".paas/rendered" / doc["name"]
    payload = {
        "name": doc["name"],
        "namespace": doc["namespace"],
        "contract": str(contract_path),
        "rendered": str(out_dir),
        "warnings": [],
        "hasChanges": False,
        "diff": "",
    }

    validate_run = run(["python3", str(validator), str(contract_path)], env=shell_env())
    if validate_run.returncode != 0:
        payload["warnings"] = [(validate_run.stderr.strip() or validate_run.stdout.strip() or "Validation failed")]
        print_json(payload)
        return EXIT_ERROR

    render_run = run(["python3", str(bundler), str(contract_path), str(out_dir)], env=shell_env())
    if render_run.returncode != 0:
        payload["warnings"] = [(render_run.stderr.strip() or render_run.stdout.strip() or "Render failed")]
        print_json(payload)
        return EXIT_ERROR

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        print_json(payload)
        return EXIT_WARN

    diff_run = run(["kubectl", "diff", "-k", str(out_dir)], env=shell_env(kubeconfig_path))
    diff_output = "\n".join(part for part in [diff_run.stdout.strip(), diff_run.stderr.strip()] if part).strip()
    payload["diff"] = diff_output
    if diff_run.returncode == 0:
        payload["hasChanges"] = False
        print_json(payload)
        return EXIT_OK
    if diff_run.returncode == 1:
        payload["hasChanges"] = True
        print_json(payload)
        return EXIT_OK

    payload["warnings"] = [diff_output or "kubectl diff failed"]
    print_json(payload)
    return EXIT_ERROR


## ── Project helpers ─────────────────────────────────────────────────────


def load_project(path: str) -> tuple[dict[str, Any], Path]:
    project_path = Path(path).resolve()
    doc = yaml.safe_load(project_path.read_text())
    if not isinstance(doc, dict):
        raise SystemExit(f"Invalid project contract: {project_path}")
    return doc, project_path


def resolve_project_namespace(doc: dict[str, Any]) -> str:
    ns_override = (doc.get("namespace") or {}).get("name")
    if ns_override:
        return ns_override
    scope = doc.get("scope", "project")
    name = doc["name"]
    return f"platform-{name}" if scope == "platform" else f"project-{name}"


def project_app_names(doc: dict[str, Any]) -> list[str]:
    apps = doc.get("apps") or []
    names = []
    for app in apps:
        if isinstance(app, dict):
            if "name" in app:
                names.append(app["name"])
            elif "ref" in app:
                ref_path = Path(app["ref"])
                if ref_path.exists():
                    ref_doc = yaml.safe_load(ref_path.read_text())
                    if isinstance(ref_doc, dict):
                        names.append(ref_doc.get("name", "unknown"))
    return names


def build_project_status(
    project_path: str, kubeconfig_path: str | None
) -> tuple[dict[str, Any], int]:
    doc, contract_path = load_project(project_path)
    namespace = resolve_project_namespace(doc)
    app_names = project_app_names(doc)

    payload: dict[str, Any] = {
        "name": doc["name"],
        "namespace": namespace,
        "scope": doc.get("scope", "project"),
        "contract": str(contract_path),
        "apps": [],
        "warnings": [],
        "deployments": [],
        "pods": [],
        "services": [],
        "ingresses": [],
        "pvcs": [],
        "status": "unknown",
    }

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        return payload, EXIT_WARN

    result, error = kubectl_json(kubeconfig_path, ["-n", namespace, "get", "deploy,pods,svc,ingress,pvc"])

    if error:
        payload["warnings"].append(f"resources: {error}")
    else:
        grouped = {
            "Deployment": {"items": []},
            "Pod": {"items": []},
            "Service": {"items": []},
            "Ingress": {"items": []},
            "PersistentVolumeClaim": {"items": []},
        }
        for item in (result or {}).get("items", []):
            kind = item.get("kind")
            if kind in grouped:
                grouped[kind]["items"].append(item)

        payload["deployments"] = map_deployments(grouped["Deployment"])
        payload["pods"] = map_pods(grouped["Pod"])
        payload["services"] = map_services(grouped["Service"])
        payload["ingresses"] = map_ingresses(grouped["Ingress"])
        payload["pvcs"] = map_pvcs(grouped["PersistentVolumeClaim"])

    payload["status"] = summarize_status(payload["deployments"], payload["pods"])
    payload["apps"] = app_names
    exit_code = EXIT_WARN if payload["warnings"] else EXIT_OK
    return payload, exit_code


def command_project_list(kubeconfig_path: str | None) -> int:
    payload: dict[str, Any] = {
        "items": [],
        "warnings": [],
    }

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        print_json(payload)
        return EXIT_WARN

    doc, error = kubectl_json(
        kubeconfig_path,
        ["get", "namespaces", "-l", "platform.scope"],
    )
    if error:
        payload["warnings"] = [error]
        print_json(payload)
        return EXIT_WARN

    for item in (doc or {}).get("items", []):
        meta = item.get("metadata", {})
        labels = meta.get("labels", {})
        payload["items"].append({
            "name": meta.get("name"),
            "scope": labels.get("platform.scope"),
            "projectName": labels.get("project.name"),
            "creationTimestamp": meta.get("creationTimestamp"),
        })

    payload["items"].sort(key=lambda x: x.get("name") or "")
    print_json(payload)
    return EXIT_OK


def command_project_info(project_path: str, kubeconfig_path: str | None) -> int:
    doc, contract_path = load_project(project_path)
    status_payload, status_code = build_project_status(project_path, kubeconfig_path)

    result = {
        "name": doc["name"],
        "displayName": doc.get("displayName"),
        "description": doc.get("description"),
        "namespace": resolve_project_namespace(doc),
        "scope": doc.get("scope", "project"),
        "contract": str(contract_path),
        "apps": project_app_names(doc),
        "services": {
            svc: cfg.get("mode", "none")
            for svc, cfg in (doc.get("services") or {}).items()
        },
        "quotas": doc.get("quotas"),
        "telemetry": doc.get("telemetry"),
        "warnings": status_payload.get("warnings", []),
        "status": status_payload.get("status", "unknown"),
        "live": {
            "deployments": status_payload.get("deployments", []),
            "pods": status_payload.get("pods", []),
            "services": status_payload.get("services", []),
            "ingresses": status_payload.get("ingresses", []),
            "pvcs": status_payload.get("pvcs", []),
        },
    }
    print_json(result)
    return status_code


def command_project_status(project_path: str, kubeconfig_path: str | None) -> int:
    payload, code = build_project_status(project_path, kubeconfig_path)
    print_json(payload)
    return code


def command_project_events(project_path: str, kubeconfig_path: str | None) -> int:
    doc, _ = load_project(project_path)
    namespace = resolve_project_namespace(doc)
    payload = {
        "name": doc["name"],
        "namespace": namespace,
        "warnings": [],
        "events": [],
    }

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        print_json(payload)
        return EXIT_WARN

    result, error = kubectl_json(
        kubeconfig_path,
        ["-n", namespace, "get", "events", "--sort-by=.lastTimestamp"],
    )
    if error:
        payload["warnings"] = [error]
        print_json(payload)
        return EXIT_WARN

    payload["events"] = map_events(result or {})
    print_json(payload)
    return EXIT_OK


def command_project_doctor(
    project_path: str, kubeconfig_path: str | None, root_dir: str
) -> int:
    doc, contract_path = load_project(project_path)
    root = Path(root_dir).resolve()
    validator = root / "infra/scripts/platform/validate-project-contract.py"
    bundler = root / "infra/scripts/platform/render-project-bundle.py"
    namespace = resolve_project_namespace(doc)
    out_dir = root / ".paas/rendered" / f"project-{doc['name']}"

    steps: list[dict[str, Any]] = []

    validate_run = run(["python3", str(validator), str(contract_path)], env=shell_env())
    if validate_run.returncode == 0:
        steps.append({"name": "Contract validation", "status": "ok", "message": "Contract is valid"})
    else:
        steps.append({
            "name": "Contract validation",
            "status": "error",
            "message": (validate_run.stderr.strip() or validate_run.stdout.strip() or "Validation failed"),
        })

    if validate_run.returncode == 0:
        out_dir.parent.mkdir(parents=True, exist_ok=True)
        render_run = run(["python3", str(bundler), str(contract_path), str(out_dir)], env=shell_env())
        if render_run.returncode == 0:
            steps.append({"name": "Bundle render", "status": "ok", "message": "Render succeeded"})
            kustomize = run(["kubectl", "kustomize", str(out_dir)], env=shell_env())
            if kustomize.returncode == 0:
                steps.append({"name": "Kustomize build", "status": "ok", "message": "Build succeeded"})
            else:
                steps.append({
                    "name": "Kustomize build",
                    "status": "error",
                    "message": (kustomize.stderr.strip() or kustomize.stdout.strip() or "Build failed"),
                })
        else:
            steps.append({
                "name": "Bundle render",
                "status": "error",
                "message": (render_run.stderr.strip() or render_run.stdout.strip() or "Render failed"),
            })

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        steps.append({"name": "Cluster connectivity", "status": "warn", "message": "; ".join(warnings)})
    else:
        steps.append({"name": "Cluster connectivity", "status": "ok", "message": f"Cluster reachable via {auth_label(kubeconfig_path)}"})
        status_payload, _ = build_project_status(project_path, kubeconfig_path)
        if status_payload["deployments"] or status_payload["pods"]:
            steps.append({
                "name": "Live resources",
                "status": "ok",
                "message": f"{len(status_payload['deployments'])} deployment(s), {len(status_payload['pods'])} pod(s)",
            })
        else:
            steps.append({
                "name": "Live resources",
                "status": "warn",
                "message": "No live resources found in cluster for this project",
            })

    statuses = {step["status"] for step in steps}
    if "error" in statuses:
        overall = "error"
        exit_code = EXIT_ERROR
    elif "warn" in statuses:
        overall = "warn"
        exit_code = EXIT_WARN
    else:
        overall = "ok"
        exit_code = EXIT_OK

    payload = {
        "name": doc["name"],
        "namespace": namespace,
        "contract": str(contract_path),
        "rendered": str(out_dir),
        "overallStatus": overall,
        "steps": steps,
    }
    print_json(payload)
    return exit_code


def command_project_deploy(
    project_path: str, kubeconfig_path: str | None, root_dir: str
) -> int:
    doc, contract_path = load_project(project_path)
    root = Path(root_dir).resolve()
    validator = root / "infra/scripts/platform/validate-project-contract.py"
    bundler = root / "infra/scripts/platform/render-project-bundle.py"
    out_dir = root / ".paas/rendered" / f"project-{doc['name']}"

    payload: dict[str, Any] = {
        "name": doc["name"],
        "namespace": resolve_project_namespace(doc),
        "success": False,
        "output": "",
    }

    validate_run = run(["python3", str(validator), str(contract_path)], env=shell_env())
    if validate_run.returncode != 0:
        payload["output"] = validate_run.stderr.strip() or validate_run.stdout.strip() or "Validation failed"
        print_json(payload)
        return EXIT_ERROR

    out_dir.parent.mkdir(parents=True, exist_ok=True)
    render_run = run(["python3", str(bundler), str(contract_path), str(out_dir)], env=shell_env())
    if render_run.returncode != 0:
        payload["output"] = render_run.stderr.strip() or render_run.stdout.strip() or "Render failed"
        print_json(payload)
        return EXIT_ERROR

    kustomize = run(["kubectl", "kustomize", str(out_dir)], env=shell_env())
    if kustomize.returncode != 0:
        payload["output"] = kustomize.stderr.strip() or "Kustomize build failed"
        print_json(payload)
        return EXIT_ERROR

    secrets_script = root / "infra/scripts/platform/service_secrets.py"
    secrets_run = run(["python3", str(secrets_script), str(contract_path), str(out_dir)], env=shell_env(kubeconfig_path))
    if secrets_run.returncode != 0:
        payload["output"] = secrets_run.stderr.strip() or "Service secrets could not be created"
        print_json(payload)
        return EXIT_ERROR

    needs_script = root / "infra/scripts/platform/service_requirements.py"
    needs_run = run(["python3", str(needs_script), str(contract_path), str(out_dir)], env=shell_env(kubeconfig_path))
    if needs_run.returncode != 0:
        payload["output"] = needs_run.stderr.strip() or "The services of the apps could not be checked"
        print_json(payload)
        return EXIT_ERROR

    apply_run = run(["kubectl", "apply", "-k", str(out_dir)], env=shell_env(kubeconfig_path))
    payload["output"] = (apply_run.stdout.strip() + "\n" + apply_run.stderr.strip()).strip()
    if apply_run.returncode != 0:
        print_json(payload)
        return EXIT_ERROR

    payload["success"] = True
    print_json(payload)
    return EXIT_OK


def command_project_diff(
    project_path: str, kubeconfig_path: str | None, root_dir: str
) -> int:
    doc, contract_path = load_project(project_path)
    root = Path(root_dir).resolve()
    validator = root / "infra/scripts/platform/validate-project-contract.py"
    bundler = root / "infra/scripts/platform/render-project-bundle.py"
    namespace = resolve_project_namespace(doc)
    out_dir = root / ".paas/rendered" / f"project-{doc['name']}"

    payload = {
        "name": doc["name"],
        "namespace": namespace,
        "contract": str(contract_path),
        "rendered": str(out_dir),
        "warnings": [],
        "hasChanges": False,
        "diff": "",
    }

    validate_run = run(["python3", str(validator), str(contract_path)], env=shell_env())
    if validate_run.returncode != 0:
        payload["warnings"] = [(validate_run.stderr.strip() or "Validation failed")]
        print_json(payload)
        return EXIT_ERROR

    out_dir.parent.mkdir(parents=True, exist_ok=True)
    render_run = run(["python3", str(bundler), str(contract_path), str(out_dir)], env=shell_env())
    if render_run.returncode != 0:
        payload["warnings"] = [(render_run.stderr.strip() or "Render failed")]
        print_json(payload)
        return EXIT_ERROR

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        print_json(payload)
        return EXIT_WARN

    diff_run = run(["kubectl", "diff", "-k", str(out_dir)], env=shell_env(kubeconfig_path))
    diff_output = "\n".join(part for part in [diff_run.stdout.strip(), diff_run.stderr.strip()] if part).strip()
    payload["diff"] = diff_output
    if diff_run.returncode == 0:
        payload["hasChanges"] = False
        print_json(payload)
        return EXIT_OK
    if diff_run.returncode == 1:
        payload["hasChanges"] = True
        print_json(payload)
        return EXIT_OK

    payload["warnings"] = [diff_output or "kubectl diff failed"]
    print_json(payload)
    return EXIT_ERROR


def command_project_rm(
    project_path: str, kubeconfig_path: str | None, root_dir: str, *, purge: bool = False
) -> int:
    doc, contract_path = load_project(project_path)
    root = Path(root_dir).resolve()
    bundler = root / "infra/scripts/platform/render-project-bundle.py"
    out_dir = root / ".paas/rendered" / f"project-{doc['name']}"

    payload: dict[str, Any] = {
        "name": doc["name"],
        "namespace": resolve_project_namespace(doc),
        "success": False,
        "output": "",
        "purged": False,
    }

    import shutil

    shutil.rmtree(out_dir, ignore_errors=True)
    out_dir.parent.mkdir(parents=True, exist_ok=True)
    render_run = run(
        ["python3", str(bundler), str(contract_path), str(out_dir)], env=shell_env()
    )
    if render_run.returncode != 0:
        payload["output"] = render_run.stderr.strip() or "Render failed"
        print_json(payload)
        return EXIT_ERROR

    delete_run = run(
        ["kubectl", "delete", "-k", str(out_dir), "--ignore-not-found"], env=shell_env(kubeconfig_path)
    )
    combined = "\n".join(p for p in [delete_run.stdout.strip(), delete_run.stderr.strip()] if p)
    shutil.rmtree(out_dir, ignore_errors=True)

    # Keep the contract, or the resources left in the cluster could not be managed anymore.
    if delete_run.returncode != 0:
        payload["output"] = combined or "Delete failed"
        print_json(payload)
        return EXIT_ERROR

    if purge:
        contract_path.unlink(missing_ok=True)
        payload["purged"] = True
        combined += f"\nremoved: {contract_path}"

    payload["output"] = combined
    payload["success"] = True
    print_json(payload)
    return EXIT_OK


# ── Service management commands ────────────────────────────────────────

SERVICE_CATEGORIES: dict[str, dict[str, Any]] = {
    "postgres": {
        "category": "database",
        "label": "PostgreSQL",
        "icon": "DB",
        "defaultPort": 5432,
        "connectionVars": ["DATABASE_URL", "POSTGRES_HOST", "POSTGRES_PORT", "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD"],
    },
    "redis": {
        "category": "cache",
        "label": "Redis",
        "icon": "CA",
        "defaultPort": 6379,
        "connectionVars": ["REDIS_URL", "REDIS_HOST", "REDIS_PORT"],
    },
    "s3": {
        "category": "storage",
        "label": "Object storage",
        "icon": "S3",
        "defaultPort": 443,
        "connectionVars": ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY"],
    },
    "nats": {
        "category": "messaging",
        "label": "NATS",
        "icon": "MQ",
        "defaultPort": 4222,
        "connectionVars": ["NATS_URL", "NATS_HOST", "NATS_PORT"],
    },
    "keycloak": {
        "category": "auth",
        "label": "Keycloak",
        "icon": "KC",
        "defaultPort": 8080,
        "connectionVars": ["KEYCLOAK_URL", "KEYCLOAK_REALM", "KEYCLOAK_CLIENT_ID", "KEYCLOAK_CLIENT_SECRET", "KEYCLOAK_ISSUER"],
    },
}


def command_service_info(
    project_path: str, service_type: str, kubeconfig_path: str | None
) -> int:
    doc, contract_path = load_project(project_path)
    namespace = resolve_project_namespace(doc)
    project_name = doc["name"]
    services_cfg = doc.get("services") or {}
    svc_cfg = services_cfg.get(service_type)

    if not svc_cfg or svc_cfg.get("mode", "none") == "none":
        print_json({
            "error": f"Service '{service_type}' is not configured for project '{project_name}'",
        })
        return EXIT_ERROR

    mode = svc_cfg.get("mode", "none")
    meta = SERVICE_CATEGORIES.get(service_type, {})
    payload: dict[str, Any] = {
        "name": service_type,
        "projectName": project_name,
        "namespace": namespace,
        "category": meta.get("category", "unknown"),
        "label": meta.get("label", service_type),
        "icon": meta.get("icon", "??"),
        "mode": mode,
        "connectionVars": meta.get("connectionVars", []),
        "warnings": [],
        "status": "unknown",
        "connection": {},
        "config": svc_cfg.get(mode, {}),
        "resources": {},
        "storage": None,
        "image": None,
        "pods": [],
        "attachedApps": [],
        "allApps": project_app_names(doc),
    }

    if mode == "dedicated":
        ded = svc_cfg.get("dedicated", {})
        payload["image"] = ded.get("image")
        payload["storage"] = ded.get("storage")
        payload["resources"] = ded.get("resources", {})

    svc_name = f"{project_name}-{service_type}"
    default_port = meta.get("defaultPort", 0)
    if mode == "shared":
        shared = svc_cfg.get("shared", {})
        payload["connection"] = {
            "host": shared.get("host", f"{service_type}.platform-shared.svc.cluster.local"),
            "port": default_port,
            "secretName": shared.get("secretName", f"{project_name}-db-credentials" if service_type == "postgres" else f"{project_name}-{service_type}-credentials"),
            "internalUrl": f"{shared.get('host', service_type + '.platform-shared.svc.cluster.local')}:{default_port}",
        }
        if service_type == "postgres":
            payload["connection"]["database"] = shared.get("database", project_name)
        if service_type == "s3":
            payload["connection"].update(host=None, port=None, internalUrl=None,
                                         endpoint=shared.get("endpoint"), bucket=shared.get("bucket"))
    elif mode == "dedicated":
        host = f"{svc_name}.{namespace}.svc.cluster.local"
        payload["connection"] = {
            "host": host,
            "port": default_port,
            "secretName": f"{project_name}-db-credentials" if service_type == "postgres" else f"{project_name}-{service_type}-credentials",
            "internalUrl": f"{host}:{default_port}",
        }

    apps_list = doc.get("apps") or []
    for app_entry in apps_list:
        if isinstance(app_entry, dict) and "ref" in app_entry:
            ref_path = Path(app_entry["ref"])
            if not ref_path.is_absolute():
                ref_path = contract_path.parent / ref_path
            if ref_path.exists():
                try:
                    app_doc = yaml.safe_load(ref_path.read_text())
                    if isinstance(app_doc, dict):
                        if service_type in connected_services(app_doc):
                            payload["attachedApps"].append(app_doc.get("name", "unknown"))
                except Exception:
                    pass

    reachable, warnings = kubeconfig_state(kubeconfig_path)
    if not reachable:
        payload["warnings"] = warnings
        print_json(payload)
        return EXIT_WARN

    if mode == "dedicated":
        result, error = kubectl_json(
            kubeconfig_path,
            ["-n", namespace, "get", "pods",
             "-l", f"app.kubernetes.io/name={service_type},app.kubernetes.io/part-of={project_name}",
             "-o", "json"],
        )
        if result:
            pods_data = []
            all_ready = True
            for pod in result.get("items", []):
                pod_name = pod.get("metadata", {}).get("name", "unknown")
                phase = pod.get("status", {}).get("phase", "Unknown")
                ready = False
                restarts = 0
                for cs in pod.get("status", {}).get("containerStatuses", []):
                    ready = cs.get("ready", False)
                    restarts += cs.get("restartCount", 0)
                if not ready:
                    all_ready = False
                pods_data.append({
                    "name": pod_name,
                    "phase": phase,
                    "ready": ready,
                    "restarts": restarts,
                })
            payload["pods"] = pods_data
            if pods_data:
                payload["status"] = "running" if all_ready else "degraded"
            else:
                payload["status"] = "not_deployed"
        elif error:
            payload["warnings"].append(error)

        svc_result, svc_error = kubectl_json(
            kubeconfig_path,
            ["-n", namespace, "get", "svc", svc_name, "-o", "json"],
        )
        if svc_result:
            cluster_ip = svc_result.get("spec", {}).get("clusterIP")
            if cluster_ip:
                payload["connection"]["clusterIP"] = cluster_ip
    else:
        cm_name = f"{project_name}-{service_type}-config"
        result, _ = kubectl_json(
            kubeconfig_path,
            ["-n", namespace, "get", "configmap", cm_name, "-o", "json"],
        )
        payload["status"] = "configured" if result else "not_deployed"

    print_json(payload)
    return EXIT_OK


# Services that run outside the project. All the others are dedicated to one project:
# the databases of the platform also hold its own data, under a single account.
HOSTED_SERVICES = ("keycloak", "s3")


def object_storage_defaults(project_name: str) -> dict[str, str]:
    """Bucket of a project in the provider's S3 storage. Empty when the environment has none."""
    endpoint, region = os.environ.get("PAAS_S3_ENDPOINT"), os.environ.get("PAAS_S3_REGION")
    if not endpoint or not region:
        return {}
    # Bucket names are shared by all the customers of the provider: the domain makes ours unique.
    prefix = (os.environ.get("PAAS_DOMAIN") or "dev.local").replace(".", "-")
    return {"endpoint": endpoint, "region": region, "bucket": f"{prefix}-{project_name}",
            "secretName": f"{project_name}-s3-credentials"}


def command_service_add(
    project_path: str, service_type: str, mode: str,
    extra_args: list[str], kubeconfig_path: str | None
) -> int:
    doc, contract_path = load_project(project_path)
    project_name = doc["name"]

    if service_type not in SERVICE_CATEGORIES:
        print_json({"success": False, "error": f"Unknown service type: {service_type}"})
        return EXIT_ERROR

    services = doc.setdefault("services", {})
    existing = services.get(service_type, {})
    if existing.get("mode", "none") != "none":
        print_json({"success": False, "error": f"Service '{service_type}' already configured as {existing['mode']}"})
        return EXIT_ERROR

    if mode not in ("shared", "dedicated"):
        print_json({"success": False, "error": f"Invalid mode: {mode}. Use 'shared' or 'dedicated'"})
        return EXIT_ERROR

    error = None
    if mode != ("shared" if service_type in HOSTED_SERVICES else "dedicated"):
        error = (f"'{service_type}' runs outside the project: use the 'shared' mode" if service_type in HOSTED_SERVICES
                 else f"'{service_type}' is dedicated to each project: use the 'dedicated' mode")
    elif service_type == "s3":
        if not object_storage_defaults(project_name):
            error = "This environment has no object storage: set PAAS_S3_ENDPOINT and PAAS_S3_REGION"
        elif len(object_storage_defaults(project_name)["bucket"]) > 63:
            error = "The project name is too long for a bucket name (63 characters with the domain)"
    if error:
        print_json({"success": False, "error": error})
        return EXIT_ERROR

    extra_cfg: dict[str, str] = {}
    for arg in extra_args:
        if "=" in arg:
            k, v = arg.split("=", 1)
            extra_cfg[k.lstrip("-")] = v

    svc_entry: dict[str, Any] = {"mode": mode}

    if mode == "shared":
        shared: dict[str, str] = {}
        if service_type == "s3":
            shared = {key: extra_cfg.get(key, value) for key, value in object_storage_defaults(project_name).items()}
        elif service_type == "keycloak":
            shared["host"] = extra_cfg.get("host", "auth.platform-shared.svc")
            shared["secretName"] = extra_cfg.get("secretName", f"{project_name}-keycloak-credentials")
            svc_entry["realm"] = {
                "name": extra_cfg.get("realm", project_name),
                "displayName": extra_cfg.get("displayName", project_name.replace("-", " ").title()),
            }
        svc_entry["shared"] = shared
    elif mode == "dedicated":
        defaults = {
            "postgres": {"image": "postgres:16-alpine", "storage": "5Gi"},
            "redis": {"image": "redis:7.4-alpine", "storage": "1Gi"},
            "nats": {"image": "nats:2.10-alpine", "storage": "1Gi"},
        }
        svc_defaults = defaults.get(service_type, {})
        dedicated: dict[str, Any] = {
            "image": extra_cfg.get("image", svc_defaults.get("image", "")),
            "storage": extra_cfg.get("storage", svc_defaults.get("storage", "5Gi")),
        }
        preset = extra_cfg.get("preset", "small")
        presets = {
            "small": {"requests": {"cpu": "100m", "memory": "128Mi"}, "limits": {"cpu": "500m", "memory": "512Mi"}},
            "medium": {"requests": {"cpu": "250m", "memory": "256Mi"}, "limits": {"cpu": "1000m", "memory": "1Gi"}},
            "large": {"requests": {"cpu": "500m", "memory": "512Mi"}, "limits": {"cpu": "2000m", "memory": "2Gi"}},
        }
        dedicated["resources"] = presets.get(preset, presets["small"])
        svc_entry["dedicated"] = dedicated

    services[service_type] = svc_entry
    contract_path.write_text(yaml.safe_dump(doc, sort_keys=False, default_flow_style=False))

    print_json({
        "success": True,
        "service": service_type,
        "mode": mode,
        "project": project_name,
        "contractPath": str(contract_path),
    })
    return EXIT_OK


def command_service_remove(
    project_path: str, service_type: str, kubeconfig_path: str | None
) -> int:
    doc, contract_path = load_project(project_path)
    project_name = doc["name"]

    services = doc.get("services") or {}
    svc_cfg = services.get(service_type)
    if not svc_cfg or svc_cfg.get("mode", "none") == "none":
        print_json({"success": False, "error": f"Service '{service_type}' is not configured"})
        return EXIT_ERROR

    attached_apps: list[str] = []
    for app_entry in (doc.get("apps") or []):
        if isinstance(app_entry, dict) and "ref" in app_entry:
            ref_path = Path(app_entry["ref"])
            if not ref_path.is_absolute():
                ref_path = contract_path.parent / ref_path
            if ref_path.exists():
                try:
                    app_doc = yaml.safe_load(ref_path.read_text())
                    if isinstance(app_doc, dict):
                        if service_type in connected_services(app_doc):
                            attached_apps.append(app_doc.get("name", "unknown"))
                except Exception:
                    pass

    if attached_apps:
        print_json({
            "success": False,
            "error": f"Cannot remove service '{service_type}': still attached to apps: {', '.join(attached_apps)}",
            "attachedApps": attached_apps,
        })
        return EXIT_ERROR

    # Set mode to none
    services[service_type] = {"mode": "none"}
    contract_path.write_text(yaml.safe_dump(doc, sort_keys=False, default_flow_style=False))

    print_json({
        "success": True,
        "service": service_type,
        "project": project_name,
        "contractPath": str(contract_path),
    })
    return EXIT_OK


def command_service_attach(
    project_path: str, service_type: str, app_name: str,
    extra_args: list[str], kubeconfig_path: str | None
) -> int:
    doc, contract_path = load_project(project_path)
    project_name = doc["name"]

    services = doc.get("services") or {}
    svc_cfg = services.get(service_type)
    if not svc_cfg or svc_cfg.get("mode", "none") == "none":
        print_json({"success": False, "error": f"Service '{service_type}' is not configured in project '{project_name}'"})
        return EXIT_ERROR

    app_contract_path: Path | None = None
    app_doc: dict[str, Any] | None = None
    for app_entry in (doc.get("apps") or []):
        if isinstance(app_entry, dict) and "ref" in app_entry:
            ref_path = Path(app_entry["ref"])
            if not ref_path.is_absolute():
                ref_path = contract_path.parent / ref_path
            if ref_path.exists():
                try:
                    candidate = yaml.safe_load(ref_path.read_text())
                    if isinstance(candidate, dict) and candidate.get("name") == app_name:
                        app_contract_path = ref_path
                        app_doc = candidate
                        break
                except Exception:
                    pass

    if not app_contract_path or not app_doc:
        print_json({"success": False, "error": f"App '{app_name}' not found in project '{project_name}'"})
        return EXIT_ERROR

    if service_type in connected_services(app_doc):
        print_json({"success": False, "error": f"Service '{service_type}' is already attached to '{app_name}'"})
        return EXIT_ERROR
    attached = app_doc.setdefault("attachedServices", [])

    alias = None
    params: dict[str, Any] = {}
    theme_params: dict[str, str] = {}

    for arg in extra_args:
        if arg.startswith("--as="):
            alias = arg.split("=", 1)[1]
        elif arg.startswith("--secret-name="):
            params["secretName"] = arg.split("=", 1)[1]
        elif arg.startswith("--theme-login="):
            theme_params["login"] = arg.split("=", 1)[1]

    entry: dict[str, Any] = {"service": service_type}
    if alias:
        entry["as"] = alias
    if theme_params:
        params["theme"] = theme_params
    if params:
        entry["params"] = params

    attached.append(entry)
    app_contract_path.write_text(yaml.safe_dump(app_doc, sort_keys=False, default_flow_style=False))

    print_json({
        "success": True,
        "service": service_type,
        "app": app_name,
        "alias": alias,
        "project": project_name,
    })
    return EXIT_OK


def command_service_detach(
    project_path: str, service_type: str, app_name: str,
    kubeconfig_path: str | None
) -> int:
    doc, contract_path = load_project(project_path)
    project_name = doc["name"]

    app_contract_path: Path | None = None
    app_doc: dict[str, Any] | None = None
    for app_entry in (doc.get("apps") or []):
        if isinstance(app_entry, dict) and "ref" in app_entry:
            ref_path = Path(app_entry["ref"])
            if not ref_path.is_absolute():
                ref_path = contract_path.parent / ref_path
            if ref_path.exists():
                try:
                    candidate = yaml.safe_load(ref_path.read_text())
                    if isinstance(candidate, dict) and candidate.get("name") == app_name:
                        app_contract_path = ref_path
                        app_doc = candidate
                        break
                except Exception:
                    pass

    if not app_contract_path or not app_doc:
        print_json({"success": False, "error": f"App '{app_name}' not found in project '{project_name}'"})
        return EXIT_ERROR

    if service_type not in connected_services(app_doc):
        print_json({"success": False, "error": f"Service '{service_type}' is not attached to '{app_name}'"})
        return EXIT_ERROR

    for field in ("requires", "attachedServices"):
        kept = [a for a in app_doc.pop(field, None) or [] if a.get("service") != service_type]
        if kept:
            app_doc[field] = kept

    app_contract_path.write_text(yaml.safe_dump(app_doc, sort_keys=False, default_flow_style=False))

    print_json({
        "success": True,
        "service": service_type,
        "app": app_name,
        "project": project_name,
    })
    return EXIT_OK


def main() -> int:
    commands = [
        "create", "ps", "info", "status", "events", "doctor", "diff",
        "deploy", "rm", "restart", "refresh",
        "build", "logs", "pod", "describe", "url", "metrics", "health",
        "project_list", "project_info", "project_status", "project_events",
        "project_doctor", "project_deploy", "project_diff", "project_rm",
        "project_keycloak_bootstrap", "project_keycloak_apply",
        "service_info", "service_add", "service_remove",
        "service_attach", "service_detach",
    ]
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=commands)
    parser.add_argument("--app", help="Path to app contract")
    parser.add_argument("--kubeconfig", default="")
    parser.add_argument("--root", default=str(Path(__file__).resolve().parents[3]))
    parser.add_argument("--purge", action="store_true", help="Purge contract file (rm)")
    parser.add_argument("--previous", action="store_true", help="Previous container logs")
    parser.add_argument("--name", help="App name (create)")
    args, extra = parser.parse_known_args()
    args.extra = extra
    kubeconfig = args.kubeconfig or None

    if args.command == "ps":
        return command_ps(kubeconfig)
    if args.command == "project_list":
        return command_project_list(kubeconfig)
    if args.command == "create":
        if not args.name:
            raise SystemExit("--name is required for create command")
        return command_create(args.name, args.root, extra_args=args.extra)
    if not args.app:
        raise SystemExit("--app is required for this command")
    if args.command == "info":
        return command_info(args.app, kubeconfig)
    if args.command == "status":
        return command_status(args.app, kubeconfig)
    if args.command == "events":
        return command_events(args.app, kubeconfig)
    if args.command == "doctor":
        return command_doctor(args.app, kubeconfig, args.root)
    if args.command == "diff":
        return command_diff(args.app, kubeconfig, args.root)
    if args.command == "deploy":
        return command_deploy(args.app, kubeconfig, args.root)
    if args.command == "rm":
        return command_rm(args.app, kubeconfig, args.root, purge=args.purge)
    if args.command == "restart":
        return command_restart(args.app, kubeconfig)
    if args.command == "refresh":
        return command_refresh(args.app, kubeconfig, args.root)
    if args.command == "build":
        return command_build(args.app, kubeconfig, args.root)
    if args.command == "logs":
        return command_logs(args.app, kubeconfig, previous=args.previous)
    if args.command == "pod":
        return command_pod(args.app, kubeconfig)
    if args.command == "describe":
        return command_describe(args.app, kubeconfig)
    if args.command == "url":
        return command_url(args.app)
    if args.command == "metrics":
        return command_metrics(args.app, kubeconfig)
    if args.command == "health":
        return command_health(args.app, kubeconfig)
    # Project commands
    if args.command == "project_list":
        return command_project_list(kubeconfig)
    if args.command in (
        "project_info", "project_status", "project_events",
        "project_doctor", "project_deploy", "project_diff", "project_rm",
    ):
        if not args.app:
            raise SystemExit("--app is required for project commands")
    if args.command == "project_info":
        return command_project_info(args.app, kubeconfig)
    if args.command == "project_status":
        return command_project_status(args.app, kubeconfig)
    if args.command == "project_events":
        return command_project_events(args.app, kubeconfig)
    if args.command == "project_doctor":
        return command_project_doctor(args.app, kubeconfig, args.root)
    if args.command == "project_deploy":
        return command_project_deploy(args.app, kubeconfig, args.root)
    if args.command == "project_diff":
        return command_project_diff(args.app, kubeconfig, args.root)
    if args.command == "project_rm":
        return command_project_rm(args.app, kubeconfig, args.root, purge=args.purge)
    if args.command == "project_keycloak_bootstrap":
        import subprocess
        catalog = args.extra[0] if args.extra else "infra/secrets/catalog.dev.yaml"
        script = Path(args.root) / "infra" / "scripts" / "secrets" / "bootstrap-project-keycloak-dev-secrets.sh"
        result = subprocess.run(
            [str(script), args.app, catalog],
            capture_output=True,
            text=True,
            check=False,
        )
        payload = {
            "success": result.returncode == 0,
            "project": args.app,
            "catalog": catalog,
            "stdout": result.stdout,
            "stderr": result.stderr,
            "returncode": result.returncode,
        }
        print_json(payload)
        return 0 if result.returncode == 0 else EXIT_ERROR
    if args.command == "project_keycloak_apply":
        import subprocess
        catalog = args.extra[0] if args.extra else "infra/secrets/catalog.dev.yaml"
        kube = args.kubeconfig or ""
        script = Path(args.root) / "infra" / "scripts" / "secrets" / "apply-project-keycloak-realm.sh"
        cmd = [str(script), args.app, catalog]
        if kube:
            cmd.append(kube)
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            check=False,
        )
        payload = {
            "success": result.returncode == 0,
            "project": args.app,
            "catalog": catalog,
            "kubeconfig": kube,
            "stdout": result.stdout,
            "stderr": result.stderr,
            "returncode": result.returncode,
        }
        print_json(payload)
        return 0 if result.returncode == 0 else EXIT_ERROR
    # Service commands
    if args.command == "service_info":
        svc_type = args.extra[0] if args.extra else ""
        if not svc_type:
            raise SystemExit("Service type required as extra argument")
        return command_service_info(args.app, svc_type, kubeconfig)
    if args.command == "service_add":
        if len(args.extra) < 2:
            raise SystemExit("service_add requires: <service_type> <mode> [extra...]")
        return command_service_add(args.app, args.extra[0], args.extra[1], args.extra[2:], kubeconfig)
    if args.command == "service_remove":
        svc_type = args.extra[0] if args.extra else ""
        if not svc_type:
            raise SystemExit("Service type required as extra argument")
        return command_service_remove(args.app, svc_type, kubeconfig)
    if args.command == "service_attach":
        if len(args.extra) < 2:
            raise SystemExit("service_attach requires: <service_type> <app_name> [--as=ALIAS]")
        return command_service_attach(args.app, args.extra[0], args.extra[1], args.extra[2:], kubeconfig)
    if args.command == "service_detach":
        if len(args.extra) < 2:
            raise SystemExit("service_detach requires: <service_type> <app_name>")
        return command_service_detach(args.app, args.extra[0], args.extra[1], kubeconfig)
    raise SystemExit(f"Unsupported command: {args.command}")


if __name__ == "__main__":
    sys.exit(main())
