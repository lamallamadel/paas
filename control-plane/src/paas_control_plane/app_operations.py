from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any

import yaml

from ._runtime import kubeconfig, shell_env
from .app_readonly import find_app_contract
from .project_contract import remove_app_refs_for_app
from .k8s_runtime import run_kubectl
from .contract_registry import delete_contract_record


def _load_contract(contract_path: Path) -> dict[str, Any]:
    data = yaml.safe_load(contract_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"invalid app contract: {contract_path}")
    return data


def _combined(stdout: str, stderr: str, fallback: str = "") -> str:
    return "\n".join(part for part in [stdout.strip(), stderr.strip()] if part).strip() or fallback


def _run_local(root: Path, args: list[str], *, kube_path: str = "", timeout: float = 300) -> tuple[int, str, str]:
    result = subprocess.run(
        args,
        cwd=str(root),
        env=shell_env(kube_path),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=timeout,
    )
    return result.returncode, result.stdout, result.stderr


def _payload(doc: dict[str, Any], *, success: bool = False, output: str = "") -> dict[str, Any]:
    return {
        "name": doc.get("name"),
        "namespace": doc.get("namespace", "unknown"),
        "success": success,
        "output": output,
    }


def _render_dir(root: Path, doc: dict[str, Any]) -> Path:
    return root / ".paas" / "rendered" / str(doc["name"])


def _validate_app(root: Path, contract_path: Path) -> tuple[int, str, str]:
    validator = root / "infra" / "scripts" / "platform" / "validate-app-contract.py"
    return _run_local(root, ["python3", str(validator), str(contract_path)], timeout=120)


def _render_app(root: Path, contract_path: Path, out_dir: Path, *options: str) -> tuple[int, str, str]:
    bundler = root / "infra" / "scripts" / "platform" / "render-app-bundle.py"
    out_dir.parent.mkdir(parents=True, exist_ok=True)
    return _run_local(root, ["python3", str(bundler), str(contract_path), str(out_dir), *options], timeout=120)


def build_app_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    build_script = root / "infra" / "scripts" / "paas" / "build.sh"
    kube_path = kubeconfig(root)

    payload = _payload(doc)
    payload["image"] = None

    returncode, stdout, stderr = _run_local(
        root,
        ["bash", str(build_script), str(contract_path), kube_path or "", str(root)],
        kube_path=kube_path,
        timeout=900,
    )

    output = _combined(stdout, stderr)
    payload["output"] = output

    if returncode != 0:
        return payload

    for line in output.splitlines():
        if "build succeeded:" in line:
            payload["image"] = line.split("build succeeded:", 1)[1].strip()
        elif "pushed:" in line:
            payload["image"] = line.split("pushed:", 1)[1].strip()

    payload["success"] = True
    return payload


def _maybe_auto_build(root: Path, contract_path: Path, doc: dict[str, Any]) -> dict[str, Any] | None:
    source = doc.get("source") or {}
    source_type = source.get("type", "") if isinstance(source, dict) else ""
    image_val = doc.get("image", "")

    if source_type not in {"git", "local"} or image_val not in {"<will-be-set-by-build>", ""}:
        return None

    build_result = build_app_json(root, str(doc.get("name") or contract_path.name.removesuffix(".app.yaml")))
    if build_result.get("success") is not True:
        build_result["phase"] = "build"
        return build_result
    return None


def deploy_app_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    out_dir = _render_dir(root, doc)

    auto_build_failure = _maybe_auto_build(root, contract_path, doc)
    if auto_build_failure is not None:
        return auto_build_failure

    payload = _payload(doc)

    validate_code, validate_stdout, validate_stderr = _validate_app(root, contract_path)
    if validate_code != 0:
        payload["output"] = _combined(validate_stdout, validate_stderr, "Validation failed")
        return payload

    render_code, render_stdout, render_stderr = _render_app(root, contract_path, out_dir)
    if render_code != 0:
        payload["output"] = _combined(render_stdout, render_stderr, "Render failed")
        return payload

    kustomize_code, kustomize_stdout, kustomize_stderr = run_kubectl(root, ["kustomize", str(out_dir)])
    if kustomize_code != 0:
        payload["output"] = _combined(kustomize_stdout, kustomize_stderr, "Kustomize build failed")
        return payload

    apply_code, apply_stdout, apply_stderr = run_kubectl(root, ["apply", "-k", str(out_dir)])
    payload["output"] = _combined(apply_stdout, apply_stderr)
    if apply_code != 0:
        return payload

    payload["success"] = True
    return payload


def restart_app_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    name = str(doc["name"])
    namespace = str(doc["namespace"])

    payload = _payload(doc)

    restart_code, restart_stdout, restart_stderr = run_kubectl(
        root,
        ["-n", namespace, "rollout", "restart", f"deployment/{name}"],
    )
    if restart_code != 0:
        payload["output"] = _combined(restart_stdout, restart_stderr, "Restart failed")
        return payload

    status_code, status_stdout, status_stderr = run_kubectl(
        root,
        ["-n", namespace, "rollout", "status", f"deployment/{name}", "--timeout=180s"],
        timeout=210,
    )

    payload["output"] = _combined(
        "\n".join(part for part in [restart_stdout.strip(), status_stdout.strip()] if part),
        status_stderr if status_code != 0 else "",
    )
    if status_code != 0:
        return payload

    payload["success"] = True
    return payload


def refresh_app_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    name = str(doc["name"])
    namespace = str(doc["namespace"])
    out_dir = _render_dir(root, doc)

    auto_build_failure = _maybe_auto_build(root, contract_path, doc)
    if auto_build_failure is not None:
        return auto_build_failure

    payload = _payload(doc)

    validate_code, validate_stdout, validate_stderr = _validate_app(root, contract_path)
    if validate_code != 0:
        payload["output"] = _combined(validate_stdout, validate_stderr, "Validation failed")
        return payload

    render_code, render_stdout, render_stderr = _render_app(root, contract_path, out_dir)
    if render_code != 0:
        payload["output"] = _combined(render_stdout, render_stderr, "Render failed")
        return payload

    kustomize_code, kustomize_stdout, kustomize_stderr = run_kubectl(root, ["kustomize", str(out_dir)])
    if kustomize_code != 0:
        payload["output"] = _combined(kustomize_stdout, kustomize_stderr, "Kustomize build failed")
        return payload

    output_parts: list[str] = []

    apply_code, apply_stdout, apply_stderr = run_kubectl(root, ["apply", "-k", str(out_dir)])
    output_parts.append(apply_stdout.strip())
    if apply_code != 0:
        output_parts.append(apply_stderr.strip())
        payload["output"] = "\n".join(part for part in output_parts if part).strip()
        return payload

    restart_code, restart_stdout, restart_stderr = run_kubectl(
        root,
        ["-n", namespace, "rollout", "restart", f"deployment/{name}"],
    )
    output_parts.append(restart_stdout.strip())
    if restart_code != 0:
        output_parts.append(restart_stderr.strip())
        payload["output"] = "\n".join(part for part in output_parts if part).strip()
        return payload

    status_code, status_stdout, status_stderr = run_kubectl(
        root,
        ["-n", namespace, "rollout", "status", f"deployment/{name}", "--timeout=180s"],
        timeout=210,
    )
    output_parts.append(status_stdout.strip())
    if status_code != 0:
        output_parts.append(status_stderr.strip())
        payload["output"] = "\n".join(part for part in output_parts if part).strip()
        return payload

    payload["output"] = "\n".join(part for part in output_parts if part).strip()
    payload["success"] = True
    return payload


def delete_app_json(root: Path, app_name: str, *, purge: bool = False) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    out_dir = _render_dir(root, doc)

    payload = _payload(doc)
    payload["purged"] = False

    # Apps of a project share its namespace: deleting it would delete every app and all their data.
    if out_dir.exists():
        shutil.rmtree(out_dir)
    render_code, render_stdout, render_stderr = _render_app(
        root, contract_path, out_dir, "--skip-namespace-resources"
    )
    if render_code != 0:
        payload["output"] = _combined(render_stdout, render_stderr, "Render failed")
        return payload

    delete_code, delete_stdout, delete_stderr = run_kubectl(
        root,
        ["delete", "-k", str(out_dir), "--ignore-not-found", "--timeout=180s"],
        timeout=210,
    )
    payload["output"] = _combined(delete_stdout, delete_stderr)
    shutil.rmtree(out_dir)

    # Keep the contract, or the resources left in the cluster could not be managed anymore.
    if delete_code != 0:
        payload["output"] = payload["output"] or "Delete failed"
        return payload

    if purge:
        contract_name = str(doc.get("name") or app_name)
        updated_projects = remove_app_refs_for_app(root, contract_name)
        delete_contract_record("app", contract_name)
        contract_path.unlink(missing_ok=True)
        payload["purged"] = True
        payload["updatedProjects"] = updated_projects
        cleanup_output = f"removed app refs from projects: {', '.join(updated_projects)}" if updated_projects else "removed app refs from projects: none"
        payload["output"] = (payload["output"] + "\n" + cleanup_output + "\nremoved: " + str(contract_path)).strip()

    payload["success"] = True
    return payload
