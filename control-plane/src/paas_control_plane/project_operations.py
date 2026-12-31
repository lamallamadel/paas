from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any, Callable

import yaml

from . import app_charts, file_buckets, project_access
from ._runtime import kubeconfig, shell_env
from .k8s_runtime import run_kubectl
from .app_readonly import find_app_contract
from .app_revisions import delete_revisions, record_revision
from .app_secrets import forget_unused
from .embedded_apps import find_embedded_app
from .hook_store import delete_hook
from .contract_registry import delete_contract_record
from .project_readonly import find_project_contract
from .rollout import failure_text, rendered_workloads, wait_for_rollout
from .service_needs import cluster_keys, refuse, rules


def _load_project(project_path: Path) -> dict[str, Any]:
    data = yaml.safe_load(project_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"invalid project contract: {project_path}")
    return data


def _resolve_project_namespace(doc: dict[str, Any]) -> str:
    namespace = doc.get("namespace")
    if isinstance(namespace, dict) and namespace.get("name"):
        return str(namespace["name"])
    scope = str(doc.get("scope") or "project")
    name = str(doc.get("name") or "unknown")
    return f"platform-{name}" if scope == "platform" else f"project-{name}"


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
        "namespace": _resolve_project_namespace(doc),
        "success": success,
        "output": output,
    }


def _render_dir(root: Path, doc: dict[str, Any]) -> Path:
    return root / ".paas" / "rendered" / f"project-{doc['name']}"


def _validate_project(root: Path, project_path: Path) -> tuple[int, str, str]:
    validator = root / "infra" / "scripts" / "platform" / "validate-project-contract.py"
    return _run_local(root, ["python3", str(validator), str(project_path)], timeout=120)


def _render_project(root: Path, project_path: Path, out_dir: Path) -> tuple[int, str, str]:
    bundler = root / "infra" / "scripts" / "platform" / "render-project-bundle.py"
    out_dir.parent.mkdir(parents=True, exist_ok=True)
    return _run_local(root, ["python3", str(bundler), str(project_path), str(out_dir)], timeout=120)


def _create_service_secrets(root: Path, project_path: Path, out_dir: Path) -> tuple[int, str, str]:
    script = root / "infra" / "scripts" / "platform" / "service_secrets.py"
    return _run_local(root, ["python3", str(script), str(project_path), str(out_dir)],
                      kube_path=kubeconfig(root), timeout=120)


def _create_pull_secret(root: Path, out_dir: Path) -> tuple[int, str, str]:
    script = root / "infra" / "scripts" / "platform" / "registry_pull_secret.py"
    return _run_local(root, ["python3", str(script), str(out_dir)], kube_path=kubeconfig(root), timeout=120)


def _record_apps(root: Path, project: dict[str, Any], images: dict[str, dict[str, str]], actor: str | None) -> None:
    for app in project.get("apps") or []:
        if not isinstance(app, dict):
            continue
        path = root / app["ref"] if isinstance(app.get("ref"), str) else find_embedded_app(root, str(app.get("name")))
        if path and path.exists():
            doc = _load_project(path)
            record_revision(root, doc, images.get(str(doc["name"]), {}), actor=actor)
            try:
                forget_unused(root, str(doc["name"]))
            except Exception as exc:
                print(f"WARNING: old secrets of {doc['name']} not erased: {type(exc).__name__}", flush=True)


def _metrics_quietly(payload: dict[str, Any], step: Callable[[], None]) -> None:
    """The project is in place, or gone: its metrics do not make the operation a failure."""
    try:
        step()
    except Exception as exc:
        payload["output"] = _combined(str(payload["output"]), f"WARNING: {exc}")


def deploy_project_json(root: Path, project_name: str, *, actor: str | None = None) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    doc = _load_project(project_path)
    out_dir = _render_dir(root, doc)

    payload = _payload(doc)

    validate_code, validate_stdout, validate_stderr = _validate_project(root, project_path)
    if validate_code != 0:
        payload["output"] = _combined(validate_stdout, validate_stderr, "Validation failed")
        return payload

    apps, services = rules.project_apps(doc, root), doc.get("services") or {}
    if refuse(payload, apps, services, None):
        return payload

    render_code, render_stdout, render_stderr = _render_project(root, project_path, out_dir)
    if render_code != 0:
        payload["output"] = _combined(render_stdout, render_stderr, "Render failed")
        return payload

    kustomize_code, kustomize_stdout, kustomize_stderr = run_kubectl(root, ["kustomize", str(out_dir)])
    if kustomize_code != 0:
        payload["output"] = _combined(kustomize_stdout, kustomize_stderr, "Kustomize build failed")
        return payload

    secrets_code, secrets_stdout, secrets_stderr = _create_service_secrets(root, project_path, out_dir)
    if secrets_code != 0:
        payload["output"] = _combined(secrets_stdout, secrets_stderr, "Service secrets could not be created")
        return payload

    bucket_error = file_buckets.provide(root, doc, str(payload["namespace"]), out_dir)
    if bucket_error:
        payload["output"] = bucket_error
        return payload

    # Now that the passwords exist: what is still missing must be created by a person.
    live = cluster_keys(root, str(payload["namespace"]), run_kubectl)
    if refuse(payload, apps, services, rules.with_rendered(rules.rendered_keys(kustomize_stdout), live)):
        return payload

    pull_code, pull_stdout, pull_stderr = _create_pull_secret(root, out_dir)
    if pull_code != 0:
        payload["output"] = _combined(pull_stdout, pull_stderr, "The registry credential could not be created")
        return payload

    apply_code, apply_stdout, apply_stderr = run_kubectl(root, ["apply", "-k", str(out_dir)])
    payload["output"] = _combined(apply_stdout, apply_stderr)
    if apply_code != 0:
        return payload

    result = wait_for_rollout(root, str(payload["namespace"]), rendered_workloads(kustomize_stdout))
    if result.failure:
        payload["failure"] = result.failure
        payload["error"] = failure_text(result.failure)
        return payload

    _record_apps(root, doc, result.images, actor)
    _metrics_quietly(payload, lambda: app_charts.publish(root, apps))
    payload["success"] = True
    return payload


def delete_project_json(root: Path, project_name: str, *, purge: bool = False) -> dict[str, Any]:
    project_path = find_project_contract(root, project_name)
    doc = _load_project(project_path)
    out_dir = _render_dir(root, doc)
    # Read before the contract of the project disappears. They all live in its namespace.
    apps = {name: find_app_contract(root, name)
            for name in sorted(project_access.apps_of(root, {str(doc.get("name") or project_name)}))}

    payload = _payload(doc)
    payload["purged"] = False

    if out_dir.exists():
        shutil.rmtree(out_dir)
    render_code, render_stdout, render_stderr = _render_project(root, project_path, out_dir)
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

    _metrics_quietly(payload, lambda: app_charts.withdraw_project(root, str(payload["namespace"])))

    # Otherwise the next push would bring an app back.
    for name in apps:
        delete_hook(root, name)

    if purge:
        for name, path in apps.items():
            delete_contract_record("app", name)
            delete_revisions(root, name)
            path.unlink(missing_ok=True)
        project_name_value = str(doc.get("name") or project_name)
        delete_contract_record("project", project_name_value)
        project_path.unlink(missing_ok=True)
        file_buckets.retire(root, project_name_value)
        project_access.project_deleted(root, project_name_value)
        payload["purged"] = True
        payload["output"] = (payload["output"] + "\nremoved: " + str(project_path)).strip()

    payload["success"] = True
    return payload
