#!/usr/bin/env python3
"""Security guardrails enforced by the app and project contract validators."""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
PLATFORM = ROOT / "infra" / "scripts" / "platform"

APP = {
    "name": "demo",
    "namespace": "project-demo",
    "image": "nginx:1.27",
    "port": 8080,
    "healthPath": "/",
}
INLINE_APP = {k: v for k, v in APP.items() if k != "namespace"}
HOST_VOLUME = [{"name": "host", "hostPath": {"path": "/"}}]


def validate(kind: str, doc: dict) -> tuple[bool, str]:
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / f"contract.{kind}.yaml"
        path.write_text(yaml.safe_dump(doc))
        result = subprocess.run(
            [sys.executable, str(PLATFORM / f"validate-{kind}-contract.py"), str(path)],
            capture_output=True, text=True, check=False,
        )
    return result.returncode == 0, result.stdout + result.stderr


class GuardrailTest(unittest.TestCase):
    def assert_valid(self, kind, doc):
        ok, output = validate(kind, doc)
        self.assertTrue(ok, output)

    def assert_rejected(self, kind, doc, reason):
        ok, output = validate(kind, doc)
        self.assertFalse(ok, f"contract was accepted: {doc}")
        self.assertIn("INVALID", output)
        self.assertIn(reason, output)


class AppContractTest(GuardrailTest):
    def test_accepts_project_namespace(self):
        self.assert_valid("app", APP)

    def test_rejects_namespaces_outside_projects(self):
        for namespace in ("kube-system", "default", "ops-headlamp", "platform-shared",
                          "platform-dashboard", "project-", "project-demo\n"):
            with self.subTest(namespace=namespace):
                self.assert_rejected("app", {**APP, "namespace": namespace}, "namespace")

    def test_accepts_known_platform_app_in_its_own_namespace(self):
        self.assert_valid("app", {**APP, "name": "paas-dashboard", "namespace": "platform-dashboard"})

    def test_rejects_known_platform_app_in_another_platform_namespace(self):
        self.assert_rejected(
            "app", {**APP, "name": "paas-dashboard", "namespace": "platform-shared"}, "namespace")

    def test_accepts_namespaced_volume_types(self):
        self.assert_valid("app", {**APP, "extraVolumes": [
            {"name": "tmp", "emptyDir": {}},
            {"name": "conf", "configMap": {"name": "demo"}},
            {"name": "creds", "secret": {"secretName": "demo"}},
            {"name": "data", "persistentVolumeClaim": {"claimName": "demo"}},
        ]})

    def test_rejects_other_volume_types(self):
        for source in ({"hostPath": {"path": "/"}},
                       {"projected": {"sources": [{"serviceAccountToken": {"path": "t"}}]}},
                       {"nfs": {"server": "10.0.0.1", "path": "/"}},
                       {"emptyDir": {}, "hostPath": {"path": "/"}},
                       {}):
            with self.subTest(source=source):
                self.assert_rejected(
                    "app", {**APP, "extraVolumes": [{"name": "v", **source}]}, "extraVolumes")


class ProjectContractTest(GuardrailTest):
    def test_accepts_inline_app(self):
        self.assert_valid("project", {"name": "demo", "apps": [INLINE_APP]})

    def test_rejects_namespace_override_outside_projects(self):
        self.assert_rejected(
            "project", {"name": "demo", "namespace": {"name": "kube-system"}, "apps": [INLINE_APP]},
            "namespace")

    def test_rejects_platform_scope_for_unknown_project(self):
        self.assert_rejected(
            "project", {"name": "shared", "scope": "platform", "apps": [INLINE_APP]}, "namespace")

    def test_rejects_reserved_namespace_labels(self):
        for label in ("pod-security.kubernetes.io/enforce", "kubernetes.io/metadata.name", "platform.scope"):
            with self.subTest(label=label):
                self.assert_rejected(
                    "project",
                    {"name": "demo", "namespace": {"labels": {label: "x"}}, "apps": [INLINE_APP]},
                    label)

    def test_rejects_host_volume_in_inline_app(self):
        self.assert_rejected(
            "project", {"name": "demo", "apps": [{**INLINE_APP, "extraVolumes": HOST_VOLUME}]},
            "extraVolumes")

    def test_rejects_host_volume_in_referenced_app(self):
        with tempfile.NamedTemporaryFile("w", suffix=".app.yaml", dir=ROOT) as ref:
            yaml.safe_dump({**APP, "extraVolumes": HOST_VOLUME}, ref)
            ref.flush()
            self.assert_rejected(
                "project", {"name": "demo", "apps": [{"ref": Path(ref.name).name}]}, "extraVolumes")

    def test_rejects_reference_outside_repository(self):
        self.assert_rejected(
            "project", {"name": "demo", "apps": [{"ref": "../outside.app.yaml"}]}, "ref")


if __name__ == "__main__":
    unittest.main()
