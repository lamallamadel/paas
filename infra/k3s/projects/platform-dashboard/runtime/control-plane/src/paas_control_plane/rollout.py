from __future__ import annotations

import os
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

from .k8s_runtime import try_kubectl_json

POLL_SECONDS = 3
# A cause must last this long: a registry or a node may fail for a moment.
CONFIRM_SECONDS = 15
MAX_CRASHES = 3

IMAGE_REASONS = {"ImagePullBackOff", "ErrImagePull", "InvalidImageName", "ErrImageNeverPull"}
CONFIG_REASONS = {"CreateContainerConfigError", "CreateContainerError", "RunContainerError"}

MESSAGES = {
    "image": "the image cannot be pulled",
    "config": "the container cannot be created",
    "crash": "the app stops after it starts",
    "probe": "the app runs but does not answer on its health path",
    "refused": "the cluster refuses the pods",
    "capacity": "no server has room for the pods",
    "timeout": "the pods are not ready in time",
    "cluster": "the cluster does not answer",
}


@dataclass
class Rollout:
    failure: dict[str, Any] | None = None
    # Workload name -> container name -> image that the node really runs.
    images: dict[str, dict[str, str]] = field(default_factory=dict)


def failure_text(failure: dict[str, Any]) -> str:
    text = f"{failure['workload']}: {MESSAGES[failure['reason']]}"
    if failure.get("exitCode") is not None:
        text += f" (exit code {failure['exitCode']})"
    return f"{text}: {failure['detail']}" if failure.get("detail") else text


def pinned_image(image: str, running: str | None) -> str:
    """Adds the digest of the running image: a tag may point to something else later."""
    digest = re.search(r"@(sha256:[0-9a-f]{64})$", running or "")
    return image if "@" in image or not digest else f"{image}@{digest.group(1)}"


def rendered_workloads(manifests: str) -> list[tuple[str, str]]:
    return [
        (doc["kind"], doc["metadata"]["name"])
        for doc in yaml.safe_load_all(manifests)
        if isinstance(doc, dict) and doc.get("kind") in ("Deployment", "StatefulSet")
    ]


def _timeout_seconds() -> int:
    try:
        return max(10, min(600, int(os.environ.get("PAAS_ROLLOUT_TIMEOUT_SECONDS", "180"))))
    except ValueError:
        return 180


def _observed(workload: dict[str, Any]) -> bool:
    return workload.get("status", {}).get("observedGeneration", 0) >= workload["metadata"].get("generation", 0)


def _ready(workload: dict[str, Any]) -> bool:
    status, wanted = workload.get("status", {}), workload.get("spec", {}).get("replicas", 1)
    if not _observed(workload):
        return False
    if workload["kind"] == "StatefulSet":
        return status.get("updateRevision") == status.get("currentRevision") and status.get("readyReplicas", 0) == wanted
    return all(status.get(key, 0) == wanted for key in ("updatedReplicas", "replicas", "availableReplicas"))


def _owned_by(item: dict[str, Any], uid: str) -> bool:
    return any(owner.get("uid") == uid for owner in item["metadata"].get("ownerReferences") or [])


def _pods(workload: dict[str, Any], items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Pods of the version being deployed. The ones of the previous version prove nothing."""
    uid, revision_key = workload["metadata"]["uid"], "deployment.kubernetes.io/revision"
    if workload["kind"] == "Deployment":
        current = workload["metadata"].get("annotations", {}).get(revision_key)
        uid = next((
            item["metadata"]["uid"] for item in items
            if item["kind"] == "ReplicaSet" and _owned_by(item, uid)
            and item["metadata"].get("annotations", {}).get(revision_key) == current
        ), None)
    if uid is None:
        return []
    return [i for i in items if i["kind"] == "Pod" and _owned_by(i, uid) and not i["metadata"].get("deletionTimestamp")]


def _containers(pod: dict[str, Any]) -> list[dict[str, Any]]:
    status = pod.get("status", {})
    return [*(status.get("initContainerStatuses") or []), *(status.get("containerStatuses") or [])]


def _crashes(pods: list[dict[str, Any]]) -> dict[tuple[str, str], int]:
    return {(pod["metadata"]["name"], c["name"]): c.get("restartCount", 0) for pod in pods for c in _containers(pod)}


def _cause(
    workload: dict[str, Any], pods: list[dict[str, Any]], known_crashes: dict[tuple[str, str], int]
) -> tuple[dict[str, Any], bool]:
    """Why a workload is not ready, and whether waiting longer is useless."""
    def cause(reason: str, detail: str = "", exit_code: int | None = None) -> dict[str, Any]:
        return {"workload": workload["metadata"]["name"], "reason": reason, "detail": detail, "exitCode": exit_code}

    for condition in workload.get("status", {}).get("conditions") or []:
        if condition.get("type") == "ReplicaFailure" and condition.get("status") == "True":
            return cause("refused", condition.get("message", "")), True

    unready = None
    for pod in pods:
        for container in _containers(pod):
            waiting = (container.get("state") or {}).get("waiting") or {}
            if waiting.get("reason") in IMAGE_REASONS:
                return cause("image", waiting.get("message") or container.get("image", "")), True
            if waiting.get("reason") in CONFIG_REASONS:
                return cause("config", waiting.get("message", "")), True
            last = (container.get("lastState") or {}).get("terminated")
            if last and not container.get("ready"):
                detail = last.get("message") or (last["reason"] if last.get("reason") not in (None, "Error", "Completed") else "")
                crashes = container.get("restartCount", 0) - known_crashes.get((pod["metadata"]["name"], container["name"]), 0)
                return cause("crash", detail, last.get("exitCode")), crashes >= MAX_CRASHES
            if "running" in (container.get("state") or {}) and not container.get("ready"):
                unready = cause("probe")
        for condition in pod.get("status", {}).get("conditions") or []:
            if condition.get("reason") == "Unschedulable":
                return cause("capacity", condition.get("message", "")), False
    return unready or cause("timeout"), False


def _wait(root: Path, namespace: str, workloads: list[tuple[str, str]], timeout: float) -> Rollout:
    deadline = time.monotonic() + timeout
    known_crashes: dict[tuple[str, str], int] | None = None
    blocked_since: float | None = None
    while True:
        payload, error = try_kubectl_json(
            root, ["-n", namespace, "get", "deployments,statefulsets,replicasets,pods", "-o", "json"])
        if payload is None:
            cause, final = {"workload": namespace, "reason": "cluster", "detail": error or "", "exitCode": None}, False
        else:
            items = payload.get("items") or []
            found = {(item["kind"], item["metadata"]["name"]): item for item in items}
            pods = {key: _pods(found[key], items) for key in workloads if key in found}
            if known_crashes is None:
                known_crashes = _crashes([pod for group in pods.values() for pod in group])
            waiting = [key for key in workloads if key not in found or not _ready(found[key])]
            if not waiting:
                return Rollout(images={
                    name: {c["name"]: c.get("imageID", "") for pod in pods[kind, name] for c in _containers(pod)}
                    for kind, name in workloads
                })
            causes = [
                _cause(found[key], pods[key], known_crashes) if key in found and _observed(found[key])
                else ({"workload": key[1], "reason": "timeout", "detail": "", "exitCode": None}, False)
                for key in waiting
            ]
            cause, final = next((item for item in causes if item[1]), causes[0])

        now = time.monotonic()
        blocked_since = (blocked_since if blocked_since is not None else now) if final else None
        if now >= deadline or (blocked_since is not None and now - blocked_since >= CONFIRM_SECONDS):
            return Rollout(failure=cause)
        time.sleep(POLL_SECONDS)


def wait_for_rollout(
    root: Path, namespace: str, workloads: list[tuple[str, str]], *, timeout: float | None = None
) -> Rollout:
    """Waits until the pods run the deployed version, or tells why they do not.

    Services come first: an app may crash until its database answers.
    """
    images: dict[str, dict[str, str]] = {}
    for kind in ("StatefulSet", "Deployment"):
        group = [workload for workload in workloads if workload[0] == kind]
        if group:
            result = _wait(root, namespace, group, _timeout_seconds() if timeout is None else timeout)
            if result.failure:
                return result
            images |= result.images
    return Rollout(images=images)
