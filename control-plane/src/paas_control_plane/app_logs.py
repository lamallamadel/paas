from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

import yaml

from ._runtime import kubeconfig, shell_env
from .app_readonly import find_app_contract
from .k8s_runtime import kubectl_error, run_kubectl


def _load_contract(contract_path: Path) -> dict[str, Any]:
    data = yaml.safe_load(contract_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"invalid app contract: {contract_path}")
    return data


def _select_pod(
    root: Path,
    namespace: str,
    name: str,
    *,
    previous: bool = False,
) -> tuple[str | None, str | None]:
    label = f"app.kubernetes.io/name={name}"
    last_error: str | None = None

    if previous:
        returncode, stdout, stderr = run_kubectl(
            root,
            [
                "-n",
                namespace,
                "get",
                "pods",
                "-l",
                label,
                "-o",
                "custom-columns=NAME:.metadata.name,RESTARTS:.status.containerStatuses[0].restartCount",
                "--no-headers",
            ],
        )
        if returncode == 0:
            for line in stdout.strip().splitlines():
                parts = line.split()
                if len(parts) < 2:
                    continue
                try:
                    if int(parts[1]) > 0:
                        return parts[0], None
                except ValueError:
                    continue
        else:
            last_error = kubectl_error(returncode, stdout, stderr)

    returncode, stdout, stderr = run_kubectl(
        root,
        [
            "-n",
            namespace,
            "get",
            "pods",
            "-l",
            label,
            "-o",
            r"go-template={{range .items}}{{.metadata.name}}|{{if .status.containerStatuses}}{{(index .status.containerStatuses 0).ready}}{{end}}{{\"\\n\"}}{{end}}",
        ],
    )
    if returncode == 0:
        for line in stdout.strip().splitlines():
            parts = line.split("|")
            if len(parts) >= 2 and parts[1] == "true":
                return parts[0], None
    else:
        last_error = kubectl_error(returncode, stdout, stderr)

    returncode, stdout, stderr = run_kubectl(
        root,
        [
            "-n",
            namespace,
            "get",
            "pods",
            "-l",
            label,
            "-o",
            "jsonpath={.items[*].metadata.name}",
        ],
    )
    if returncode == 0:
        pods = stdout.strip().split()
        if pods:
            return pods[0], None
    else:
        last_error = kubectl_error(returncode, stdout, stderr)

    return None, last_error


def _payload(
    *,
    name: str,
    namespace: str,
    pod: str | None,
    container: str | None,
    lines: list[str],
    previous: bool,
) -> dict[str, Any]:
    return {
        "name": name,
        "namespace": namespace,
        "pod": pod,
        "container": container,
        "lines": lines,
        "previous": previous,
        "output": "\n".join(str(line) for line in lines),
    }


def _error_process(message: str) -> subprocess.Popen[str]:
    return subprocess.Popen(
        ["python3", "-c", "import sys; print(sys.argv[1])", message],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL,
        bufsize=1,
    )


def app_logs_json(root: Path, app_name: str, *, previous: bool = False) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    name = str(doc.get("name") or app_name)
    namespace = str(doc.get("namespace") or "unknown")

    pod_name, pod_error = _select_pod(root, namespace, name, previous=previous)
    if not pod_name:
        message = f"No runtime pods found for {name} in {namespace}"
        return {
            **_payload(
                name=name,
                namespace=namespace,
                pod=None,
                container=None,
                lines=[],
                previous=previous,
            ),
            "message": message,
            "warnings": [pod_error] if pod_error else [],
        }

    returncode, stdout, stderr = run_kubectl(
        root,
        ["-n", namespace, "get", "pod", pod_name, "-o", "jsonpath={.spec.containers[0].name}"],
    )
    container_name = stdout.strip() if returncode == 0 else ""
    if not container_name:
        return _payload(
            name=name,
            namespace=namespace,
            pod=pod_name,
            container=None,
            lines=[kubectl_error(returncode, stdout, stderr) if returncode != 0 else f"ERROR: no container found in pod {pod_name}"],
            previous=previous,
        )

    log_args = ["-n", namespace, "logs", pod_name, "-c", container_name, "--tail=200"]
    if previous:
        log_args.append("--previous")

    returncode, stdout, stderr = run_kubectl(root, log_args, timeout=60)
    if returncode != 0:
        error = kubectl_error(returncode, stdout, stderr)
        if previous and "previous terminated container" in error.lower():
            error = f"ERROR: no previous terminated container found for {name}"
        return _payload(
            name=name,
            namespace=namespace,
            pod=pod_name,
            container=container_name,
            lines=[error or "Failed to fetch logs"],
            previous=previous,
        )

    return _payload(
        name=name,
        namespace=namespace,
        pod=pod_name,
        container=container_name,
        lines=stdout.splitlines(),
        previous=previous,
    )


def app_logs_follow_process(
    root: Path,
    app_name: str,
    *,
    previous: bool = False,
) -> subprocess.Popen[str]:
    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    name = str(doc.get("name") or app_name)
    namespace = str(doc.get("namespace") or "unknown")

    pod_name, pod_error = _select_pod(root, namespace, name, previous=previous)
    if not pod_name:
        return _error_process(f"No runtime pods found for {name} in {namespace}")

    returncode, stdout, stderr = run_kubectl(
        root,
        ["-n", namespace, "get", "pod", pod_name, "-o", "jsonpath={.spec.containers[0].name}"],
    )
    container_name = stdout.strip() if returncode == 0 else ""
    if not container_name:
        return _error_process(
            kubectl_error(returncode, stdout, stderr)
            if returncode != 0
            else f"ERROR: no container found in pod {pod_name}"
        )

    log_args = [
        "kubectl",
        "-n",
        namespace,
        "logs",
        pod_name,
        "-c",
        container_name,
        "--tail=200",
        "--follow",
    ]
    if previous:
        log_args.append("--previous")

    return subprocess.Popen(
        log_args,
        cwd=str(root),
        env=shell_env(kubeconfig(root)),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL,
        bufsize=1,
    )
