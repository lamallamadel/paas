#!/usr/bin/env python3
"""Creating, deleting and mapping apps must not harm the rest of the project."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))
os.environ.pop("DATABASE_URL", None)

from paas_control_plane import app_operations, project_operations, project_topology  # noqa: E402
from paas_control_plane.app_contract import create_app_contract  # noqa: E402
from paas_control_plane.project_contract import add_app_ref_to_project_contract  # noqa: E402
from paas_control_plane.project_create import create_project_json  # noqa: E402


class ContractLifecycle(unittest.TestCase):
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
        self.examples = contracts / "examples"

        create_project_json(self.root, "acme")
        result = create_app_contract(self.app(), self.root, write=True)
        self.assertTrue(result.success, result.validation.errors)
        add_app_ref_to_project_contract(
            {"projectName": "acme", "appRef": result.contract_path}, self.root, write=True
        )

    def app(self, **changes):
        return {"name": "api", "projectName": "acme", "image": "ghcr.io/acme/api:1.0", **changes}

    def delete_app(self, code=0, error=""):
        """Runs the deletion and returns its result with the kinds given to kubectl."""
        kinds = []

        def kubectl(_root, args, **_options):
            bundle = Path(args[args.index("-k") + 1])
            for name in yaml.safe_load((bundle / "kustomization.yaml").read_text())["resources"]:
                kinds.extend(doc["kind"] for doc in yaml.safe_load_all((bundle / name).read_text()) if doc)
            return code, "", error

        with mock.patch.object(app_operations, "run_kubectl", kubectl):
            return app_operations.delete_app_json(self.root, "api", purge=True), kinds

    def test_two_apps_cannot_use_the_same_host(self):
        result = create_app_contract(self.app(name="web", host="api.dev.local"), self.root, write=True)
        self.assertFalse(result.success)
        self.assertIn("api.dev.local", " ".join(result.validation.errors))
        self.assertFalse((self.examples / "web.app.yaml").exists())
        self.assertTrue(create_app_contract(self.app(name="web"), self.root, write=True).success)

    def test_host_of_an_app_written_in_a_project_is_taken(self):
        (self.examples / "shop.project.yaml").write_text(yaml.safe_dump(
            {"name": "shop", "apps": [{"name": "front", "ingress": {"host": "shop.dev.local"}}]}))
        self.assertFalse(create_app_contract(self.app(name="web", host="shop.dev.local"), self.root).success)

    def test_deleting_an_app_keeps_the_namespace_of_the_project(self):
        result, kinds = self.delete_app()
        self.assertTrue(result["success"])
        self.assertIn("Deployment", kinds)
        for shared in ("Namespace", "ResourceQuota", "LimitRange", "NetworkPolicy"):
            self.assertNotIn(shared, kinds)
        self.assertFalse((self.examples / "api.app.yaml").exists())

    def test_deleting_an_app_keeps_its_contract_when_the_cluster_fails(self):
        result, _ = self.delete_app(1, "connection refused")
        self.assertFalse(result["success"])
        self.assertIn("connection refused", result["output"])
        self.assertTrue((self.examples / "api.app.yaml").exists())

    def test_deleting_a_project_keeps_its_contract_when_the_cluster_fails(self):
        with mock.patch.object(project_operations, "run_kubectl", return_value=(1, "", "connection refused")):
            result = project_operations.delete_project_json(self.root, "acme", purge=True)
        self.assertFalse(result["success"])
        self.assertTrue((self.examples / "acme.project.yaml").exists())

    def test_an_invalid_app_leaves_no_contract_behind(self):
        result = create_app_contract(self.app(name="web", projectName="", namespace="kube-system"), self.root, write=True)
        self.assertFalse(result.success)
        self.assertFalse((self.examples / "web.app.yaml").exists())

    def test_topology_includes_apps_added_by_reference(self):
        path = self.examples / "api.app.yaml"
        contract = yaml.safe_load(path.read_text())
        contract["attachedServices"] = [{"service": "postgres"}]
        path.write_text(yaml.safe_dump(contract))
        with mock.patch.object(project_topology, "try_kubectl_json", return_value=(None, "down")):
            topology = project_topology.project_topology_json(self.root, "acme")
        self.assertEqual([node["id"] for node in topology["nodes"]], ["api"])
        self.assertEqual(topology["edges"], [{"from": "api", "to": "postgres", "type": "attached-service"}])


if __name__ == "__main__":
    unittest.main()
