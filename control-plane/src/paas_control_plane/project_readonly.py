from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any

import yaml

from .project_contract import find_project_contract
from .contract_registry import restore_contracts


def _examples_dir(root: Path) -> Path:
    return root / "infra" / "platform-contract" / "examples"


def _load_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"project contract must be a YAML object: {path}")
    return data


def list_project_contracts(root: Path) -> list[tuple[str, Path]]:
    restore_contracts(root, kind="project")
    projects: list[tuple[str, Path]] = []
    for path in sorted(_examples_dir(root).glob("*.project.yaml")):
        try:
            data = _load_yaml(path)
        except Exception:
            continue
        name = str(data.get("name") or path.name.removesuffix(".project.yaml"))
        projects.append((name, path))
    return projects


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


def _timeout_seconds() -> float:
    raw = os.environ.get("PAAS_CONTROL_PLANE_COMMAND_TIMEOUT_MS", "45000")
    try:
        timeout_ms = int(raw)
    except ValueError:
        timeout_ms = 45000
    return max(timeout_ms, 1000) / 1000


def _shell_env(kubeconfig: str) -> dict[str, str]:
    env = dict(os.environ)
    home = env.get("HOME", "/home/ubuntu")
    env["PATH"] = f"{home}/bin:{env.get('PATH', '')}"
    if kubeconfig:
        env["KUBECONFIG"] = kubeconfig
    return env


def _extract_json_object(output: str) -> dict[str, Any]:
    trimmed = output.strip()
    if not trimmed:
        raise ValueError("empty JSON output from paas runtime helper")

    lines = trimmed.splitlines()
    for index in range(len(lines) - 1, -1, -1):
        candidate = "\n".join(lines[index:]).strip()
        if not candidate.startswith("{"):
            continue
        try:
            payload = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        if isinstance(payload, dict):
            return payload

    payload = json.loads(trimmed)
    if not isinstance(payload, dict):
        raise ValueError("runtime helper JSON output must be an object")
    return payload


def _allowed_exit_codes(command: str) -> set[int]:
    if command in {"project_doctor", "project_diff"}:
        return {0, 1, 2}
    return {0, 2}


def _run_runtime_command(
    root: Path,
    command: str,
    project_path: Path | None = None,
) -> dict[str, Any]:
    if command not in {
        "project_list",
        "project_info",
        "project_status",
        "project_events",
        "project_doctor",
        "project_diff",
    }:
        raise ValueError(f"unsupported project readonly command: {command}")

    helper = root / "infra" / "scripts" / "paas" / "paas_json.py"
    if not helper.exists():
        raise FileNotFoundError(f"paas JSON helper not found: {helper}")

    kubeconfig = _kubeconfig(root)
    args = [
        "python3",
        str(helper),
        command,
        "--root",
        str(root),
    ]
    if project_path is not None:
        args.extend(["--app", str(project_path)])
    if kubeconfig:
        args.extend(["--kubeconfig", kubeconfig])

    result = subprocess.run(
        args,
        cwd=str(root),
        env=_shell_env(kubeconfig),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=_timeout_seconds(),
    )

    if result.returncode not in _allowed_exit_codes(command):
        combined = "\n".join(part for part in [result.stdout.strip(), result.stderr.strip()] if part)
        raise RuntimeError(combined or f"paas runtime helper failed with code {result.returncode}")

    return _extract_json_object(result.stdout)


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


def list_projects_json(root: Path) -> dict[str, Any]:
    restore_contracts(root, kind="project")
    contract_payload = _contract_project_list(root)
    contract_items = contract_payload.get("items") if isinstance(contract_payload, dict) else []
    
    # Map contract projects by their project name
    project_map = {item["projectName"]: item for item in contract_items}

    warnings: list[str] = []
    try:
        runtime_payload = _run_runtime_command(root, "project_list")
        runtime_items = runtime_payload.get("items") if isinstance(runtime_payload, dict) else []
        raw_warnings = runtime_payload.get("warnings") if isinstance(runtime_payload, dict) else []
        if isinstance(raw_warnings, list):
            warnings.extend(str(item) for item in raw_warnings)
            
        # Merge live k3s data (like creationTimestamp) into the contract-defined items
        for runtime_item in runtime_items:
            proj_name = runtime_item.get("projectName")
            if proj_name and proj_name in project_map:
                project_map[proj_name]["creationTimestamp"] = runtime_item.get("creationTimestamp")
                project_map[proj_name]["scope"] = runtime_item.get("scope") or project_map[proj_name]["scope"]
            elif proj_name:
                # Discovered a namespace in K3s that isn't in the registry
                project_map[proj_name] = runtime_item
                
    except Exception as exc:
        warnings.append(f"Unable to resolve live project list via control-plane runtime helper: {exc}")
        
    merged_items = list(project_map.values())
    merged_items.sort(key=lambda item: str(item.get("name") or ""))

    return {"items": merged_items, "warnings": warnings}


def project_info_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _run_runtime_command(root, "project_info", project_path)


def project_status_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _run_runtime_command(root, "project_status", project_path)


def project_events_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _run_runtime_command(root, "project_events", project_path)


def project_doctor_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _run_runtime_command(root, "project_doctor", project_path)


def project_diff_json(root: Path, project_name: str) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    return _run_runtime_command(root, "project_diff", project_path)
