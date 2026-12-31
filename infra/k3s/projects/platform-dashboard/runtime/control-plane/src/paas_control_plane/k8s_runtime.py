from __future__ import annotations

import json
import os
import subprocess
import threading
from concurrent.futures import Future
from pathlib import Path
from typing import Any

from ._runtime import kubeconfig, shell_env

# Each kubectl takes about 50 MB, and one page asks several questions: the others wait for their turn.
MAX_KUBECTL = 6
_kubectl_slots = threading.BoundedSemaphore(MAX_KUBECTL)

_shared_lock = threading.Lock()
_shared_reads: dict[tuple[str, ...], Future] = {}

NO_CLUSTER = "No cluster selected, set KUBECONFIG to its kubeconfig file"


def kubectl_error(returncode: int, stdout: str, stderr: str) -> str:
    return stderr.strip() or stdout.strip() or f"kubectl exited with {returncode}"


def run_kubectl(
    root: Path,
    args: list[str],
    *,
    timeout: float = 30,
    stdin: str | None = None,
) -> tuple[int, str, str]:
    kube_path = kubeconfig(root)
    if kube_path == os.devnull and args[0] != "kustomize":
        return 1, "", NO_CLUSTER
    with _kubectl_slots:
        result = subprocess.run(
            ["kubectl", *args],
            cwd=str(root),
            env=shell_env(kube_path),
            text=True,
            input=stdin,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            timeout=timeout,
        )
    return result.returncode, result.stdout, result.stderr


def run_kubectl_json(
    root: Path,
    args: list[str],
    *,
    timeout: float = 30,
) -> dict[str, Any]:
    returncode, stdout, stderr = run_kubectl(root, args, timeout=timeout)
    if returncode != 0:
        raise RuntimeError(kubectl_error(returncode, stdout, stderr))

    payload = json.loads(stdout)
    if not isinstance(payload, dict):
        raise ValueError("kubectl JSON output must be an object")
    return payload


def try_kubectl_json(
    root: Path,
    args: list[str],
    *,
    timeout: float = 30,
) -> tuple[dict[str, Any] | None, str | None]:
    try:
        returncode, stdout, stderr = run_kubectl(root, args, timeout=timeout)
    except Exception as exc:
        return None, str(exc)

    if returncode != 0:
        return None, kubectl_error(returncode, stdout, stderr)

    try:
        payload = json.loads(stdout)
    except json.JSONDecodeError as exc:
        return None, f"kubectl returned invalid JSON: {exc}"

    if not isinstance(payload, dict):
        return None, "kubectl JSON output must be an object"

    return payload, None


def shared_kubectl_json(root: Path, args: list[str]) -> tuple[dict[str, Any] | None, str | None]:
    """Like try_kubectl_json, but the same question asked at the same time reaches the cluster once.

    For screens only: the answer may have been requested just before a change.
    Nothing is kept once it is there. Callers must not modify it.
    """
    key = (str(root), *args)
    with _shared_lock:
        pending = _shared_reads.get(key)
        first = pending is None
        if first:
            pending = _shared_reads[key] = Future()
    if first:
        try:
            pending.set_result(try_kubectl_json(root, args))
        except BaseException as exc:
            pending.set_exception(exc)
            raise
        finally:
            with _shared_lock:
                del _shared_reads[key]
    return pending.result()
