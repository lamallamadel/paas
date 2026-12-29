#!/usr/bin/env python3
"""Every namespace declares a pod security level, and our own workloads respect it.

Kubernetes refuses new pods that break the level of their namespace, so a mistake
here would only show up as a deployment that never starts.
"""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
PLATFORM = ROOT / "infra" / "scripts" / "platform"
EXAMPLES = ROOT / "infra" / "platform-contract" / "examples"
LABEL = "pod-security.kubernetes.io/enforce"

# Promtail reads the logs of the nodes, which baseline forbids.
PRIVILEGED = {"platform-observability"}
# Runs an operator that is not in this repository.
UNKNOWN = {"infisical-system"}
# Refers to a contract that does not exist, so it cannot be rendered or deployed.
BROKEN = {"project-dashboard.project.yaml"}

BASELINE_CAPABILITIES = {
    "AUDIT_WRITE", "CHOWN", "DAC_OVERRIDE", "FOWNER", "FSETID", "KILL", "MKNOD",
    "NET_BIND_SERVICE", "SETFCAP", "SETGID", "SETPCAP", "SETUID", "SYS_CHROOT",
}


def baseline_errors(spec: dict) -> list[str]:
    """What the baseline level refuses, for the fields used in this repository."""
    errors = [key for key in ("hostNetwork", "hostPID", "hostIPC") if spec.get(key)]
    errors += [f"hostPath {v.get('name')}" for v in spec.get("volumes") or [] if "hostPath" in v]
    contexts = [spec.get("securityContext") or {}]
    for container in (spec.get("containers") or []) + (spec.get("initContainers") or []):
        context = container.get("securityContext") or {}
        contexts.append(context)
        if context.get("privileged"):
            errors.append("privileged")
        if context.get("procMount", "Default") != "Default":
            errors.append("procMount")
        added = set((context.get("capabilities") or {}).get("add") or [])
        errors += [f"capability {name}" for name in sorted(added - BASELINE_CAPABILITIES)]
        errors += [f"hostPort {p['hostPort']}" for p in container.get("ports") or [] if p.get("hostPort")]
    for context in contexts:
        if (context.get("seccompProfile") or {}).get("type") == "Unconfined":
            errors.append("seccomp Unconfined")
        if context.get("sysctls"):
            errors.append("sysctls")
    return errors


def documents(path: Path):
    return [doc for doc in yaml.safe_load_all(path.read_text()) if isinstance(doc, dict)]


def workloads(docs):
    for doc in docs:
        spec = doc.get("spec") or {}
        if doc.get("kind") == "CronJob":
            spec = (spec.get("jobTemplate") or {}).get("spec") or {}
        pod = doc["spec"] if doc.get("kind") == "Pod" else (spec.get("template") or {}).get("spec")
        if pod and "containers" in pod:
            yield doc["metadata"].get("namespace"), f"{doc['kind']}/{doc['metadata']['name']}", pod


class PodSecurity(unittest.TestCase):
    def check(self, docs, source):
        for doc in docs:
            if doc.get("kind") != "Namespace":
                continue
            name = doc["metadata"]["name"]
            with self.subTest(namespace=name, source=source):
                level = (doc["metadata"].get("labels") or {}).get(LABEL)
                expected = None if name in UNKNOWN else "privileged" if name in PRIVILEGED else "baseline"
                self.assertEqual(level, expected)
        for namespace, name, pod in workloads(docs):
            if namespace not in PRIVILEGED:
                with self.subTest(workload=name, source=source):
                    self.assertEqual(baseline_errors(pod), [])

    def test_manifests(self):
        paths = [p for p in sorted((ROOT / "infra/k3s").rglob("*.yaml")) if "runtime" not in p.parts]
        self.assertTrue(paths)
        for path in paths:
            self.check(documents(path), str(path.relative_to(ROOT)))

    def test_generated_bundles(self):
        for kind in ("app", "project"):
            for contract in sorted(EXAMPLES.glob(f"*.{kind}.yaml")):
                if contract.name in BROKEN:
                    continue
                with tempfile.TemporaryDirectory() as tmp:
                    subprocess.run(
                        [sys.executable, str(PLATFORM / f"render-{kind}-bundle.py"), str(contract), tmp],
                        check=True, capture_output=True,
                    )
                    files = sorted(Path(tmp).rglob("*.yaml"))
                    self.assertTrue(files)
                    self.check([doc for f in files for doc in documents(f)], contract.name)

    def test_image_build(self):
        app = {"name": "demo", "namespace": "project-demo", "source": {
            "type": "git", "repo": "https://github.com/acme/demo", "registry": "ghcr.io/acme"}}
        with tempfile.NamedTemporaryFile("w", suffix=".app.yaml") as handle:
            yaml.safe_dump(app, handle)
            handle.flush()
            job = subprocess.run([sys.executable, str(PLATFORM / "render-build-job.py"), handle.name,
                                  "--image", "ghcr.io/acme/demo:1", "--id", "1"],
                                 check=True, capture_output=True, text=True).stdout
        self.check([yaml.safe_load(job)], "build")

    def test_the_check_sees_forbidden_settings(self):
        pod = {
            "hostNetwork": True,
            "volumes": [{"name": "h", "hostPath": {"path": "/"}}],
            "containers": [{"securityContext": {"privileged": True, "capabilities": {"add": ["SYS_ADMIN"]}},
                            "ports": [{"hostPort": 80}]}],
        }
        self.assertEqual(len(baseline_errors(pod)), 5)


if __name__ == "__main__":
    unittest.main()
