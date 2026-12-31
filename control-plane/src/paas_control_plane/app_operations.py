from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Callable

import yaml

from . import app_charts
from ._runtime import kubeconfig, shell_env
from .app_readonly import find_app_contract
from .project_contract import remove_app_refs_for_app
from .k8s_runtime import run_kubectl
from .app_secrets import forget_app, forget_unused
from .app_revisions import delete_revisions, get_revision, record_revision
from .hook_store import delete_hook
from .contract_registry import delete_contract_record
from .embedded_apps import bundle_options, save_app_contract
from .rollout import failure_text, rendered_workloads, wait_for_rollout
from .project_access import build_refusal
from .service_needs import cluster_keys, project_of, refuse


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
    refusal = build_refusal(root, app_name, doc)
    if refusal:
        payload["error"] = payload["output"] = refusal
        return payload

    returncode, stdout, stderr = _run_local(
        root,
        ["bash", str(build_script), str(contract_path), kube_path or "", str(root)],
        kube_path=kube_path,
        # The build stops by itself before this.
        timeout=60 * int((doc.get("source") or {}).get("timeoutMinutes", 20)) + 120,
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


def _create_pull_secret(root: Path, out_dir: Path) -> tuple[int, str, str]:
    script = root / "infra" / "scripts" / "platform" / "registry_pull_secret.py"
    return _run_local(root, ["python3", str(script), str(out_dir)], kube_path=kubeconfig(root), timeout=120)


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


def _wait_for_app(root: Path, payload: dict[str, Any], workloads: list[tuple[str, str]]) -> dict[str, dict[str, str]]:
    """Completes the payload of an operation, and returns the images that run."""
    result = wait_for_rollout(root, str(payload["namespace"]), workloads)
    if result.failure:
        payload["failure"] = result.failure
        payload["error"] = failure_text(result.failure)
    payload["success"] = result.failure is None
    return result.images


def _rollout_app(
    root: Path, app_name: str, *, restart: bool, actor: str | None = None, restored_from: int | None = None
) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    out_dir = _render_dir(root, doc)

    # Before the build, which can take several minutes.
    payload = _payload(doc)
    project = project_of(root, doc)
    services = None if project is None else project.get("services") or {}
    if refuse(payload, [doc], services, cluster_keys(root, str(doc["namespace"]), run_kubectl)):
        return payload

    auto_build_failure = _maybe_auto_build(root, contract_path, doc)
    if auto_build_failure is not None:
        return auto_build_failure
    doc = _load_contract(contract_path)  # The build writes the image.

    validate_code, validate_stdout, validate_stderr = _validate_app(root, contract_path)
    if validate_code != 0:
        payload["output"] = _combined(validate_stdout, validate_stderr, "Validation failed")
        return payload

    render_code, render_stdout, render_stderr = _render_app(root, contract_path, out_dir, *bundle_options(root, contract_path))
    if render_code != 0:
        payload["output"] = _combined(render_stdout, render_stderr, "Render failed")
        return payload

    kustomize_code, manifests, kustomize_stderr = run_kubectl(root, ["kustomize", str(out_dir)])
    if kustomize_code != 0:
        payload["output"] = _combined(manifests, kustomize_stderr, "Kustomize build failed")
        return payload

    secret_code, secret_stdout, secret_stderr = _create_pull_secret(root, out_dir)
    if secret_code != 0:
        payload["output"] = _combined(secret_stdout, secret_stderr, "The registry credential could not be created")
        return payload

    commands = [["apply", "-k", str(out_dir)]]
    if restart:
        commands.append(["-n", str(doc["namespace"]), "rollout", "restart", f"deployment/{doc['name']}"])
    for command in commands:
        code, stdout, stderr = run_kubectl(root, command)
        payload["output"] = _combined(payload["output"], _combined(stdout, stderr if code != 0 else ""))
        if code != 0:
            return payload

    images = _wait_for_app(root, payload, rendered_workloads(manifests))
    if payload["success"]:
        record_revision(root, doc, images.get(str(doc["name"]), {}), actor=actor, restored_from=restored_from)
        _finish_quietly(payload, lambda: app_charts.publish(root, [doc]))
        # Not after a rollback: the version that was left may be wanted again.
        if restored_from is None:
            _finish_quietly(payload, lambda: forget_unused(root, app_name))
    return payload


def _finish_quietly(payload: dict[str, Any], step: Callable[[], None]) -> None:
    """The deployment is done: old values that stay, or missing metrics, do not make it a failure."""
    try:
        step()
    except Exception as exc:
        payload["output"] = _combined(str(payload["output"]), f"WARNING: {exc}")


def deploy_app_json(root: Path, app_name: str, *, actor: str | None = None) -> dict[str, Any]:
    return _rollout_app(root, app_name, restart=False, actor=actor)


def refresh_app_json(root: Path, app_name: str, *, actor: str | None = None) -> dict[str, Any]:
    return _rollout_app(root, app_name, restart=True, actor=actor)


def announced_image_error(doc: dict[str, Any], image: Any) -> str | None:
    """A CI can change the version of an app, not replace it with something else."""
    current = str(doc.get("image", "")).split("@")[0]
    repository = re.sub(r":[^:/]+$", "", current)
    if not isinstance(image, str) or not re.fullmatch(r"[^\s@]+@sha256:[0-9a-f]{64}", image):
        return "image must be pinned by digest, like registry/name@sha256:..."
    if image.split("@")[0] != repository:
        return f"the image must come from the same repository: {repository}"
    return None


def _replace_contract(root: Path, contract_path: Path, name: str, yaml_text: str) -> str | None:
    """Checks the new contract before it replaces the current one. Returns what is wrong."""
    with tempfile.TemporaryDirectory() as tmp:
        candidate = Path(tmp) / contract_path.name
        candidate.write_text(yaml_text, encoding="utf-8")
        code, stdout, stderr = _validate_app(root, candidate)
    if code != 0:
        return _combined(stdout, stderr, "Validation failed")
    save_app_contract(root, name, contract_path, yaml_text)
    return None


def release_app_json(root: Path, app_name: str, *, image: Any = None, actor: str | None = None) -> dict[str, Any]:
    """Deploys a new version: the image that a CI announces or, without one, a build of the source."""
    if image is None:
        built = build_app_json(root, app_name)
        if built.get("success") is not True:
            return {**built, "phase": "build"}
        return _rollout_app(root, app_name, restart=False, actor=actor)

    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    payload = _payload(doc)
    error = announced_image_error(doc, image)
    if error:
        payload["error"] = error
        return payload
    refused = _replace_contract(root, contract_path, str(doc["name"]), yaml.safe_dump(
        {**doc, "image": image}, sort_keys=False, default_flow_style=False))
    if refused:
        payload["output"] = refused
        return payload
    return _rollout_app(root, app_name, restart=False, actor=actor)


def rollback_app_json(root: Path, app_name: str, revision: int, *, actor: str | None = None) -> dict[str, Any]:
    """Deploys the contract of a past deployment again. The data of the app does not change."""
    contract_path = find_app_contract(root, app_name)
    doc = _load_contract(contract_path)
    payload = _payload(doc)
    item = get_revision(root, str(doc["name"]), revision)
    if item is None:
        payload["error"] = f"revision {revision} of {app_name} no longer exists"
        return payload

    # The rules may have changed since: check before replacing the contract.
    refused = _replace_contract(root, contract_path, str(doc["name"]), item["yamlText"])
    if refused:
        payload["output"] = refused
        return payload
    return _rollout_app(root, app_name, restart=False, actor=actor, restored_from=revision)


def restart_app_json(root: Path, app_name: str) -> dict[str, Any]:
    doc = _load_contract(find_app_contract(root, app_name))
    payload = _payload(doc)
    code, stdout, stderr = run_kubectl(
        root, ["-n", str(doc["namespace"]), "rollout", "restart", f"deployment/{doc['name']}"])
    payload["output"] = _combined(stdout, stderr if code != 0 else "", "Restart failed" if code != 0 else "")
    if code == 0:
        _wait_for_app(root, payload, [("Deployment", str(doc["name"]))])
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

    # Otherwise the next push would bring the app back.
    delete_hook(root, str(doc.get("name") or app_name))

    _finish_quietly(payload, lambda: app_charts.withdraw(root, str(doc["namespace"]), str(doc["name"])))
    _finish_quietly(payload, lambda: forget_app(root, str(doc["name"]), str(doc["namespace"])))

    if purge:
        contract_name = str(doc.get("name") or app_name)
        updated_projects = remove_app_refs_for_app(root, contract_name)
        delete_contract_record("app", contract_name)
        delete_revisions(root, contract_name)
        contract_path.unlink(missing_ok=True)
        payload["purged"] = True
        payload["updatedProjects"] = updated_projects
        cleanup_output = f"removed app refs from projects: {', '.join(updated_projects)}" if updated_projects else "removed app refs from projects: none"
        payload["output"] = (payload["output"] + "\n" + cleanup_output + "\nremoved: " + str(contract_path)).strip()

    payload["success"] = True
    return payload
