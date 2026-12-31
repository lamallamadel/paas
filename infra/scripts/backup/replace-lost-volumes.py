#!/usr/bin/env python3
"""After the loss of a server and its disk: gives empty volumes to the apps whose data was on it.

    KUBECONFIG=... PAAS_ENV=... replace-lost-volumes.py <server> [--confirm <server>]

Without --confirm, only shows what would change. The data is then restored with restore.sh.
Files are never erased: if the disk still exists, they stay on it. Can be stopped and run again."""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
from typing import Any

LOST = "paas.dev/lost-claim"          # on a volume: the claim to create again
REPLICAS = "paas.dev/replicas-before-loss"  # on an app: what to start again
WORKLOADS = ("Deployment", "StatefulSet")


class Kubectl:
    def run(self, *args: str, stdin: str | None = None) -> str:
        done = subprocess.run(["kubectl", *args], input=stdin, capture_output=True, text=True, check=False, timeout=180)
        if done.returncode:
            sys.exit(f"ERROR: kubectl {' '.join(args[:4])}: {done.stderr.strip()}\nRun this command again to go on.")
        return done.stdout

    def read(self, kinds: tuple[str, ...]) -> list[dict[str, Any]]:
        return json.loads(self.run("get", ",".join(kinds), "-A", "-o", "json"))["items"]

    def change(self, verb: str, kind: str, name: str, namespace: str | None = None, body: dict[str, Any] | None = None) -> None:
        where = ["-n", namespace] if namespace else []
        if verb == "create":
            self.run("create", *where, "-f", "-", stdin=json.dumps(body))
        elif verb == "delete":
            self.run("delete", kind, name, *where, "--ignore-not-found", "--timeout=120s")
        else:
            self.run("patch", kind, name, *where, "--type=merge", "-p", json.dumps(body))

    def wait_stopped(self, namespace: str, claims: set[str]) -> None:
        for _ in range(60):
            nodes = {node["metadata"]["name"] for node in self.read(("Node",))}
            pods = [pod for pod in json.loads(self.run("get", "pods", "-n", namespace, "-o", "json"))["items"]
                    if claims & _claims_of(pod["spec"])]
            if not pods:
                return
            for pod in pods:
                # Nobody is left to confirm that a pod of a removed server has stopped.
                gone = pod["spec"].get("nodeName") not in nodes | {None}
                self.run("delete", "pod", pod["metadata"]["name"], "-n", namespace, "--ignore-not-found", "--wait=false",
                         *(["--force", "--grace-period=0"] if gone else []))
            time.sleep(3)
        sys.exit(f"ERROR: apps of {namespace} do not stop. Run this command again to go on.")


def _claims_of(pod: dict[str, Any]) -> set[str]:
    return {v["persistentVolumeClaim"]["claimName"] for v in pod.get("volumes") or [] if "persistentVolumeClaim" in v}


def _key(item: dict[str, Any]) -> tuple[str, str]:
    return item["metadata"].get("namespace", ""), item["metadata"]["name"]


def _annotation(item: dict[str, Any], name: str) -> str | None:
    return (item["metadata"].get("annotations") or {}).get(name)


def _on(node: str, volume: dict[str, Any]) -> bool:
    terms = volume["spec"].get("nodeAffinity", {}).get("required", {}).get("nodeSelectorTerms", [])
    return any(e["key"] == "kubernetes.io/hostname" and e.get("values") == [node]
               for term in terms for e in term.get("matchExpressions", []))


def _uses(workload: dict[str, Any], namespace: str, claim: str) -> bool:
    space, name = _key(workload)
    templates = [t["metadata"]["name"] for t in workload["spec"].get("volumeClaimTemplates") or []]
    return space == namespace and (claim in _claims_of(workload["spec"]["template"]["spec"])
                                   or any(re.fullmatch(rf"{re.escape(f'{t}-{name}')}-\d+", claim) for t in templates))


def _new_claim(old: dict[str, Any]) -> dict[str, Any]:
    meta = old["metadata"]
    kept = {k: v for k, v in (meta.get("annotations") or {}).items()
            if "kubernetes.io/" not in k}
    return {"apiVersion": "v1", "kind": "PersistentVolumeClaim",
            "metadata": {"name": meta["name"], "namespace": meta["namespace"], "labels": meta.get("labels") or {}, "annotations": kept},
            "spec": {k: v for k, v in old["spec"].items() if k != "volumeName"}}


def main(args: list[str], cluster: Any) -> int:
    if len(args) not in (1, 3) or (len(args) == 3 and args[1:] != ["--confirm", args[0]]):
        print(__doc__)
        return 2
    node = args[0]
    items = cluster.read(("PersistentVolume", "PersistentVolumeClaim", *WORKLOADS))
    claims = {_key(i): i for i in items if i["kind"] == "PersistentVolumeClaim"}
    workloads = [i for i in items if i["kind"] in WORKLOADS]
    stopped = [w for w in workloads if _annotation(w, REPLICAS)]
    lost = [i for i in items if i["kind"] == "PersistentVolume" and i["spec"].get("claimRef") and _on(node, i)]
    if stopped:
        # Run again: every lost volume is marked. The others are the new ones.
        lost = [volume for volume in lost if _annotation(volume, LOST)]
    refs = [(v["spec"]["claimRef"]["namespace"], v["spec"]["claimRef"]["name"]) for v in lost]
    users = [w for w in workloads if any(_uses(w, *ref) for ref in refs)]

    if not lost and not stopped:
        print(f"No volume was on {node}.")
        return 0
    for namespace, name in refs:
        print(f"lost      {namespace}/{name}")
    for workload in users:
        print(f"restarted {workload['metadata']['namespace']}: {workload['kind']} {workload['metadata']['name']}")
    if len(args) == 1:
        print(f"\nThese apps will stop, then start again with empty volumes. To go on: --confirm {node}")
        return 1

    if not stopped:
        for volume, ref in zip(lost, refs):
            if not _annotation(volume, LOST):
                if ref not in claims:
                    continue
                cluster.change("patch", "PersistentVolume", volume["metadata"]["name"], body={
                    "metadata": {"annotations": {LOST: json.dumps(_new_claim(claims[ref]))}},
                    "spec": {"persistentVolumeReclaimPolicy": "Retain"}})
    for workload in users:
        if not _annotation(workload, REPLICAS):
            cluster.change("patch", workload["kind"], workload["metadata"]["name"], workload["metadata"]["namespace"], {
                "metadata": {"annotations": {REPLICAS: str(workload["spec"].get("replicas", 1))}}, "spec": {"replicas": 0}})
    for namespace in sorted({ref[0] for ref in refs}):
        cluster.wait_stopped(namespace, {name for space, name in refs if space == namespace})

    marked = {_key(i)[1]: _annotation(i, LOST) for i in cluster.read(("PersistentVolume",))}
    for volume, (namespace, name) in zip(lost, refs):
        volume_name, saved = volume["metadata"]["name"], marked.get(volume["metadata"]["name"])
        if not saved:
            continue
        current = claims.get((namespace, name))
        if current and current["spec"].get("volumeName") == volume_name:
            cluster.change("delete", "PersistentVolumeClaim", name, namespace)
            current = None
        if not current:
            cluster.change("create", "PersistentVolumeClaim", name, namespace, json.loads(saved))
        cluster.change("delete", "PersistentVolume", volume_name)
        print(f"replaced  {namespace}/{name}")

    for workload in cluster.read(WORKLOADS):
        before = _annotation(workload, REPLICAS)
        if before:
            cluster.change("patch", workload["kind"], workload["metadata"]["name"], workload["metadata"]["namespace"], {
                "metadata": {"annotations": {REPLICAS: None}}, "spec": {"replicas": int(before)}})
    print("OK: the apps start with empty volumes. Now restore their data with restore.sh.")
    return 0


if __name__ == "__main__":
    for variable in ("KUBECONFIG", "PAAS_ENV"):
        if not os.environ.get(variable):
            sys.exit(f"ERROR: {variable} is required")
    kubectl = Kubectl()
    actual = kubectl.run("-n", "kube-system", "get", "configmap", "paas-environment", "--ignore-not-found", "-o", "jsonpath={.data.name}")
    if actual != os.environ["PAAS_ENV"]:
        sys.exit(f"ERROR: PAAS_ENV is {os.environ['PAAS_ENV']}, but this cluster is {actual or 'not marked'}.")
    sys.exit(main(sys.argv[1:], kubectl))
