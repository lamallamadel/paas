#!/usr/bin/env python3
"""A project receives a bucket prepared in advance, and never the files of another one (ADR-0015)."""
import json
import os
import re
import sys
import tempfile
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "control-plane/src"), str(ROOT / "infra/scripts/platform")]
os.environ.pop("DATABASE_URL", None)

from paas_control_plane import file_buckets, project_operations, project_services, server  # noqa: E402

import service_requirements as rules  # noqa: E402

SETTINGS = {"PAAS_DOMAIN": "paas.vercite.ai", "PAAS_S3_ENDPOINT": "https://s3.gra.io.cloud.ovh.net", "PAAS_S3_REGION": "gra"}


def keys(*names):
    return {name: {"access_key_id": f"id-{name}", "secret_access_key": f"key-{name}"} for name in names}


class Pool(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.pool = self.root / "pool.json"
        self.fill("files-01", "files-02")
        settings = mock.patch.dict(os.environ, {**SETTINGS, "PAAS_FILES_POOL_PATH": str(self.pool)})
        settings.start()
        self.addCleanup(settings.stop)
        found = mock.patch.object(project_services, "find_project_contract", lambda _root, name: self.contract(name))
        found.start()
        self.addCleanup(found.stop)

    def fill(self, *names):
        self.pool.write_text(json.dumps(keys(*names)))

    def contract(self, name):
        path = self.root / f"{name}.project.yaml"
        if not path.exists():
            path.write_text(yaml.safe_dump({"name": name, "services": {}}))
        return path

    def add(self, project):
        return project_services.add_service_json(self.root, project, "s3", "shared")

    def shared(self, project):
        return yaml.safe_load(self.contract(project).read_text())["services"]["s3"]["shared"]

    def provide(self, project, answer=(0, "", "")):
        """The error, and what was sent to the cluster."""
        calls = []

        def kubectl(_root, args, *, stdin=None, **_):
            calls.append((args, stdin))
            return answer if stdin else (0, "", "")

        doc = yaml.safe_load(self.contract(project).read_text())
        with mock.patch.object(file_buckets, "run_kubectl", kubectl):
            return file_buckets.provide(self.root, doc, f"project-{project}", self.root), calls

    def test_each_project_receives_its_own_bucket(self):
        self.assertTrue(self.add("acme")["success"])
        self.assertTrue(self.add("other")["success"])
        self.assertEqual(self.shared("acme"), {"endpoint": SETTINGS["PAAS_S3_ENDPOINT"], "region": "gra",
                                               "bucket": "files-01", "secretName": "acme-s3-credentials"})
        self.assertEqual(self.shared("other")["bucket"], "files-02")

    def test_an_empty_pool_is_explained_and_changes_nothing(self):
        self.fill("files-01")
        self.add("acme")
        result = self.add("other")
        self.assertFalse(result["success"])
        self.assertIn("no bucket is free", result["error"])
        self.assertEqual(yaml.safe_load(self.contract("other").read_text())["services"], {})

    def test_removing_the_service_keeps_the_bucket_for_the_project(self):
        self.add("acme")
        project_services.remove_service_json(self.root, "acme", "s3")
        self.add("other")
        self.add("acme")
        self.assertEqual(self.shared("acme")["bucket"], "files-01")

    def test_the_bucket_of_a_deleted_project_is_never_given_again(self):
        self.add("acme")
        file_buckets.retire(self.root, "acme")
        self.contract("acme").unlink()
        self.add("acme")
        self.assertEqual(self.shared("acme")["bucket"], "files-02")
        self.assertFalse(self.add("other")["success"])

    def test_deployment_gives_the_keys_to_the_project_only(self):
        self.add("acme")
        error, calls = self.provide("acme")
        self.assertIsNone(error)
        secret = json.loads(calls[-1][1])
        self.assertEqual(secret["metadata"], {"name": "acme-s3-credentials", "namespace": "project-acme"})
        self.assertEqual(secret["stringData"], {"S3_ACCESS_KEY": "id-files-01", "S3_SECRET_KEY": "key-files-01"})
        # An app reads its keys there, whichever way it is connected.
        for app in ({"requires": [{"service": "s3"}]}, {"attachedServices": [{"service": "s3"}]}):
            app = {"name": "web", "namespace": "project-acme", **app}
            self.assertEqual(rules.object_name(app, "s3", rules.SECRET), secret["metadata"]["name"])
            self.assertEqual(rules.problems(app, None, lambda kind, _: set(secret["stringData"]) if kind == rules.SECRET
                                            else {"S3_ENDPOINT", "S3_REGION", "S3_BUCKET"}), [])
        self.assertNotIn("key-files-01", json.dumps([args for args, _ in calls]))
        # The namespace comes first: a new project has none.
        self.assertIn("namespace.yaml", " ".join(calls[0][0]))

    def test_deploying_again_keeps_the_keys_in_place(self):
        self.add("acme")
        self.assertIsNone(self.provide("acme", (1, "", 'secrets "acme-s3-credentials" already exists (AlreadyExists)'))[0])

    def test_a_contract_cannot_name_the_bucket_of_another_project(self):
        self.add("acme")
        for bucket in ("files-01", "files-02"):
            self.contract("thief").write_text(yaml.safe_dump({"name": "thief", "services": {
                "s3": {"mode": "shared", "shared": {"bucket": bucket}}}}))
            error, calls = self.provide("thief")
            self.assertIn(bucket, error)
            self.assertEqual(calls, [])

    def test_a_used_bucket_that_left_the_pool_is_an_error(self):
        self.add("acme")
        self.fill("files-02")
        self.assertIn("files-01", self.provide("acme")[0])

    def test_a_refusal_of_the_cluster_does_not_show_the_keys(self):
        self.add("acme")
        error, _ = self.provide("acme", (1, "", "denied for key-files-01"))
        self.assertIn("refused", error)
        self.assertNotIn("key-files-01", error)

    def test_a_bucket_made_by_hand_keeps_its_own_secret(self):
        self.contract("acme").write_text(yaml.safe_dump({"name": "acme", "services": {
            "s3": {"mode": "shared", "shared": {"bucket": "paas-vercite-ai-acme"}}}}))
        self.assertEqual(self.provide("acme"), (None, []))
        self.contract("none")
        self.assertEqual(self.provide("none"), (None, []))

    def test_without_a_pool_nothing_changes(self):
        self.pool.unlink()
        self.add("acme")
        self.assertEqual(self.shared("acme")["bucket"], "paas-vercite-ai-acme")
        self.assertIsNone(file_buckets.free_count(self.root))

    def test_the_free_buckets_are_counted(self):
        self.assertIsNone(file_buckets.free_count(self.root))
        file_buckets.sync(self.root)
        self.assertEqual(file_buckets.free_count(self.root), 2)
        self.add("acme")
        self.assertEqual(file_buckets.free_count(self.root), 1)
        # A larger pool is noticed without a restart. A bucket withdrawn before use is not free.
        self.fill("files-01", "files-03", "files-04")
        file_buckets.sync(self.root)
        self.assertEqual(file_buckets.free_count(self.root), 2)

    def metrics(self):
        http = ThreadingHTTPServer(("127.0.0.1", 0), server.ControlPlaneHandler)
        self.addCleanup(http.server_close)
        self.addCleanup(http.shutdown)
        threading.Thread(target=http.serve_forever, daemon=True).start()
        with urllib.request.urlopen(f"http://127.0.0.1:{http.server_port}/metrics", timeout=10) as answer:
            return answer.read().decode()

    def test_prometheus_reads_the_number_and_nothing_else(self):
        with mock.patch.object(server, "ROOT_DIR", self.root):
            self.assertEqual(self.metrics(), "")
            file_buckets.sync(self.root)
            self.add("acme")
            self.assertEqual(self.metrics().splitlines()[-1], "paas_free_buckets 1")
            self.assertNotIn("files-0", self.metrics())


class Wiring(unittest.TestCase):
    def docs(self, name):
        folder = ROOT / "infra/k3s/projects/platform-dashboard"
        return list(yaml.safe_load_all((folder / name).read_text()))

    def test_only_the_worker_holds_the_keys(self):
        self.assertIn("paas-files-pool", (json.dumps(self.docs("deployment-operations-worker.yaml"))))
        self.assertNotIn("paas-files-pool", (json.dumps(self.docs("deployment-control-plane.yaml"))))

    def test_deploying_and_deleting_use_the_pool(self):
        source = Path(project_operations.__file__).read_text()
        self.assertRegex(source, r"provide\(root, doc")
        self.assertTrue(re.search(r"if purge:.*retire\(root", source, re.S))


if __name__ == "__main__":
    unittest.main()
