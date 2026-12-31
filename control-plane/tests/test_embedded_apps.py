#!/usr/bin/env python3
"""An app written in the contract of its project is managed like any other app."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))
os.environ.pop("DATABASE_URL", None)

from paas_control_plane import app_operations, app_readonly, project_operations, project_readonly  # noqa: E402
from paas_control_plane.app_contract import create_app_contract  # noqa: E402
from paas_control_plane.app_revisions import list_revisions_json  # noqa: E402
from paas_control_plane.app_manifests import app_manifests_json  # noqa: E402
from paas_control_plane.project_create import create_project_json  # noqa: E402
from paas_control_plane.rollout import Rollout  # noqa: E402

# An app only has network rules for its own traffic: these ones belong to the project.
SHARED = {"Namespace", "ResourceQuota", "LimitRange", "deny-all", "allow-dns-egress", "allow-ingress-from-traefik"}
NEW = "ghcr.io/lamallamadel/aether-server@sha256:" + "a" * 64



def kind(doc):
    return doc["metadata"]["name"] if doc["kind"] == "NetworkPolicy" else doc["kind"]


class EmbeddedApps(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        contracts = self.root / "infra" / "platform-contract"
        (contracts / "examples").mkdir(parents=True)
        for item in (ROOT / "infra" / "platform-contract").iterdir():
            if item.name != "examples":
                (contracts / item.name).symlink_to(item)
        (self.root / "infra" / "scripts").symlink_to(ROOT / "infra" / "scripts")
        self.project = contracts / "examples" / "aether.project.yaml"
        self.project.write_text((contracts / "staging" / "aether.project.yaml").read_text())
        patch = mock.patch.dict(os.environ, {"PAAS_DOMAIN": "paas.vercite.ai", "PAAS_ENV": "staging"})
        patch.start()
        self.addCleanup(patch.stop)

    def entry(self, name="aether-server"):
        return next((a for a in yaml.safe_load(self.project.read_text())["apps"] if a.get("name") == name), None)

    def deploy(self, action):
        applied = []

        def kubectl(_root, args, **_options):
            if "kustomize" in args or "-k" in args:
                bundle = Path(args[-1] if "kustomize" in args else args[args.index("-k") + 1])
                for name in yaml.safe_load((bundle / "kustomization.yaml").read_text())["resources"]:
                    applied.extend(kind(d) for d in yaml.safe_load_all((bundle / name).read_text()) if d)
            return 0, "", ""

        with mock.patch.object(app_operations, "run_kubectl", kubectl), \
                mock.patch.object(app_operations, "_create_pull_secret", lambda *_: (0, "", "")), \
                mock.patch.object(app_operations, "wait_for_rollout", lambda *_: Rollout()):
            return action(), applied

    def test_it_is_found_with_the_namespace_of_its_project(self):
        with mock.patch.object(app_readonly, "shared_kubectl_json", lambda *_a, **_k: ({"items": []}, None)):
            info = app_readonly.app_info_json(self.root, "aether-server")
            listed = [item["name"] for item in app_readonly.list_apps_json(self.root)["items"]]
        self.assertEqual((info["name"], info["namespace"]), ("aether-server", "project-aether"))
        self.assertEqual(len(listed), 7)
        with self.assertRaises(FileNotFoundError):
            app_readonly.find_app_contract(self.root, "aether-unknown")

    def test_the_project_lists_it_even_without_a_contract_of_its_own(self):
        with mock.patch.object(project_readonly, "registry_enabled", lambda: True), \
                mock.patch.object(project_readonly, "get_contract_record", lambda *_: None):
            names = project_readonly._project_app_names_from_contract(self.project, yaml.safe_load(self.project.read_text()))
        self.assertIn("aether-server", names)
        self.assertEqual(len(names), 7)

    def test_it_is_found_in_the_registry(self):
        record = {"kind": "project", "name": "aether", "path": "infra/platform-contract/examples/aether.project.yaml",
                  "yamlText": self.project.read_text()}
        from paas_control_plane import embedded_apps
        with mock.patch.object(app_readonly, "registry_enabled", lambda: True), \
                mock.patch.object(app_readonly, "get_contract_record", lambda *_: None), \
                mock.patch.object(embedded_apps, "registry_enabled", lambda: True), \
                mock.patch.object(embedded_apps, "list_contract_records", lambda kind: [record] if kind == "project" else []):
            path = app_readonly.find_app_contract(self.root, "aether-rag")
        self.assertEqual(yaml.safe_load(path.read_text())["namespace"], "project-aether")

    def test_its_manifests_leave_the_namespace_to_the_project(self):
        kinds = {kind(d) for m in app_manifests_json(self.root, "aether-server")["manifests"]
                 for d in yaml.safe_load_all(m["content"]) if d}
        self.assertIn("Deployment", kinds)
        self.assertFalse(kinds & SHARED)

    def test_deploying_it_leaves_the_namespace_to_the_project(self):
        result, kinds = self.deploy(lambda: app_operations.deploy_app_json(self.root, "aether-server"))
        self.assertTrue(result["success"], result)
        self.assertIn("Deployment", kinds)
        self.assertFalse(set(kinds) & SHARED)

    def test_a_new_version_and_a_rollback_are_written_in_the_project(self):
        before = self.entry()
        self.assertTrue(self.deploy(lambda: app_operations.deploy_app_json(self.root, "aether-server"))[0]["success"])
        result, _ = self.deploy(lambda: app_operations.release_app_json(self.root, "aether-server", image=NEW))
        self.assertTrue(result["success"], result)
        self.assertEqual(self.entry(), {**before, "image": NEW})
        self.assertFalse((self.project.parent / "aether-server.app.yaml").exists())

        result, _ = self.deploy(lambda: app_operations.rollback_app_json(self.root, "aether-server", 1))
        self.assertTrue(result["success"], result)
        self.assertEqual(self.entry(), before)

    def test_a_built_image_is_written_in_the_project(self):
        (self.root / "control-plane").symlink_to(ROOT / "control-plane")
        path = app_readonly.find_app_contract(self.root, "aether-server")
        script = ROOT / "infra/scripts/paas/update_contract_image.py"
        result = subprocess.run([sys.executable, str(script), str(path), NEW], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.entry()["image"], NEW)

    def test_deploying_the_project_keeps_a_version_of_each_app(self):
        doc = yaml.safe_load(self.project.read_text())
        project_operations._record_apps(self.root, doc, {}, "admin")
        self.assertEqual(len(list_revisions_json(self.root, "aether-server")["revisions"]), 1)

    def test_removing_it_keeps_the_other_apps(self):
        others = [a["name"] for a in yaml.safe_load(self.project.read_text())["apps"] if a["name"] != "aether-mind"]
        with mock.patch.object(app_operations, "run_kubectl", lambda *_a, **_k: (0, "", "")):
            result = app_operations.delete_app_json(self.root, "aether-mind", purge=True)
        self.assertTrue(result["success"], result)
        self.assertEqual([a["name"] for a in yaml.safe_load(self.project.read_text())["apps"]], others)

    def test_another_app_cannot_take_its_name(self):
        create_project_json(self.root, "other")
        with self.assertRaises(FileExistsError):
            create_app_contract({"name": "aether-server", "projectName": "other", "image": "ghcr.io/acme/api:1.0"},
                                self.root, write=True)


if __name__ == "__main__":
    unittest.main()
