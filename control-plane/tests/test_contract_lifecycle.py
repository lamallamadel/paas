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

from paas_control_plane import app_operations, contract_registry, project_contract, project_operations, project_services, project_topology  # noqa: E402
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

    def delete_project(self, purge=True):
        hooks, revisions = [], []
        with mock.patch.object(project_operations, "run_kubectl", return_value=(0, "", "")), \
                mock.patch.object(project_operations.app_charts, "withdraw_project"), \
                mock.patch.object(project_operations, "delete_hook", lambda _root, app: hooks.append(app)), \
                mock.patch.object(project_operations, "delete_revisions", lambda _root, app: revisions.append(app)):
            result = project_operations.delete_project_json(self.root, "acme", purge=purge)
        self.assertTrue(result["success"], result)
        return hooks, revisions

    def test_deleting_a_project_deletes_its_apps_and_no_other(self):
        create_project_json(self.root, "shop")
        # In the namespace of the project, but not in its list: it disappears with the namespace too.
        self.assertTrue(create_app_contract(self.app(name="alone"), self.root, write=True).success)
        self.assertTrue(create_app_contract(self.app(name="front", projectName="shop"), self.root, write=True).success)
        hooks, revisions = self.delete_project()
        self.assertEqual(sorted(hooks), ["alone", "api"])
        self.assertEqual(sorted(revisions), ["alone", "api"])
        self.assertEqual(sorted(path.name for path in self.examples.iterdir()), ["front.app.yaml", "shop.project.yaml"])
        # The name can be used again.
        self.assertFalse(project_operations.project_access.namespace_used(self.root, "project-acme"))

    def test_a_project_that_keeps_its_contract_keeps_those_of_its_apps(self):
        hooks, revisions = self.delete_project(purge=False)
        self.assertEqual((hooks, revisions), (["api"], []))
        self.assertTrue((self.examples / "api.app.yaml").exists())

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



class SeparateDisks(unittest.TestCase):
    """The API and each worker have their own disk: they only share the database."""

    REF = "infra/platform-contract/examples/acme-api.app.yaml"

    def setUp(self):
        self.records = {}
        self.store("project", "acme", "infra/platform-contract/examples/acme.project.yaml",
                   {"name": "acme", "services": {"postgres": {"mode": "dedicated"}}, "apps": [{"ref": self.REF}]})
        # The file is not named after the app.
        self.store("app", "api", self.REF, {"name": "api", "image": "acme/api:1"})
        for name, value in {
            "registry_enabled": lambda: True,
            "get_contract_record": lambda kind, name: self.records.get((kind, name)),
            "list_contract_records": lambda kind=None: [r for (k, _), r in self.records.items() if kind in (None, k)],
        }.items():
            patch = mock.patch.object(project_contract, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        patch = mock.patch.object(project_services, "save_contract",
                                  lambda root, kind, name, path, text: self.store(kind, name, str(path.relative_to(root)), yaml.safe_load(text)))
        patch.start()
        self.addCleanup(patch.stop)

    def store(self, kind, name, path, doc):
        self.records[kind, name] = {"kind": kind, "name": name, "path": path, "yamlText": yaml.safe_dump(doc)}

    def disk(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        return Path(tmp.name)

    def attached(self, root):
        return project_services.service_info_json(root, "acme", "postgres")["attachedApps"]

    def test_attachment_is_visible_from_every_disk(self):
        api, worker = self.disk(), self.disk()
        self.assertEqual(self.attached(api), [])
        result = project_services.attach_service_json(worker, "acme", "postgres", "api")
        self.assertTrue(result["success"], result)
        self.assertEqual(self.attached(api), ["api"])

    def test_deployment_reads_the_latest_version_of_the_apps(self):
        worker = self.disk()
        project_contract.find_project_contract(worker, "acme")
        self.store("app", "api", self.REF, {"name": "api", "image": "acme/api:2"})
        project_contract.find_project_contract(worker, "acme")
        self.assertEqual(yaml.safe_load((worker / self.REF).read_text())["image"], "acme/api:2")


class ContractFiles(unittest.TestCase):
    """Each listing writes the contract files again, while other requests read them."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.path = self.root / "acme.project.yaml"
        self.path.write_text("name: acme\n")

    def test_a_reader_never_sees_a_file_being_written(self):
        with self.path.open() as reader:
            contract_registry.materialize_contract_record(self.root, {"path": "acme.project.yaml", "yamlText": "name: new\n"})
            self.assertEqual(reader.read(), "name: acme\n")
        self.assertEqual(self.path.read_text(), "name: new\n")
        self.assertEqual([item.name for item in self.root.iterdir()], ["acme.project.yaml"])

    def test_a_change_is_recorded_even_if_a_listing_writes_the_old_file_back(self):
        recorded = []
        def record(root, kind, name, path, yaml_text):
            self.path.write_text("name: old\n")
            recorded.append(yaml_text)
            return True
        with mock.patch.object(contract_registry, "_upsert_contract_text", record):
            self.assertTrue(contract_registry.save_contract(self.root, "project", "acme", self.path, "name: new\n"))
        self.assertEqual(recorded, ["name: new\n"])
        self.assertEqual(self.path.read_text(), "name: new\n")


if __name__ == "__main__":
    unittest.main()
