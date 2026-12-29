#!/usr/bin/env python3
"""Project files live in the provider's S3 storage, outside the cluster (ADR-0015)."""
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "control-plane/src"), str(ROOT / "infra/scripts/paas")]
os.environ.pop("DATABASE_URL", None)

import paas_json  # noqa: E402
from paas_control_plane import project_services  # noqa: E402

SETTINGS = {"PAAS_DOMAIN": "paas.vercite.ai", "PAAS_S3_ENDPOINT": "https://s3.gra.io.cloud.ovh.net", "PAAS_S3_REGION": "gra"}
SHARED = {"endpoint": "https://s3.gra.io.cloud.ovh.net", "region": "gra",
          "bucket": "paas-vercite-ai-acme", "secretName": "acme-s3-credentials"}


class ObjectStorage(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.contract = Path(tmp.name) / "acme.project.yaml"
        self.write({})
        for target in (mock.patch.object(project_services, "find_project_contract", lambda *_: self.contract),
                       mock.patch.object(project_services, "upsert_contract_file"),
                       mock.patch.dict(os.environ, SETTINGS)):
            target.start()
            self.addCleanup(target.stop)

    def write(self, services, name="acme"):
        self.contract.write_text(yaml.safe_dump({"name": name, "services": services}))

    def services(self):
        return yaml.safe_load(self.contract.read_text())["services"]

    def add(self, mode="shared"):
        return project_services.add_service_json(self.contract.parent, "acme", "s3", mode)

    def render(self):
        script = ROOT / "infra/scripts/platform/render-project-bundle.py"
        with tempfile.TemporaryDirectory() as out:
            subprocess.run([sys.executable, str(script), str(self.contract), out], check=True, capture_output=True)
            files = yaml.safe_load((Path(out) / "kustomization.yaml").read_text())["resources"]
            return [yaml.safe_load((Path(out) / name).read_text()) for name in files]

    def test_added_service_uses_the_storage_of_the_environment(self):
        self.assertTrue(self.add()["success"])
        self.assertEqual(self.services(), {"s3": {"mode": "shared", "shared": SHARED}})

    def test_command_line_writes_the_same_contract(self):
        with contextlib.redirect_stdout(io.StringIO()) as out:
            paas_json.command_service_add(str(self.contract), "s3", "shared", [], None)
        self.assertTrue(json.loads(out.getvalue())["success"], out.getvalue())
        self.assertEqual(self.services(), {"s3": {"mode": "shared", "shared": SHARED}})

    def test_there_is_no_storage_server_in_the_cluster(self):
        self.assertFalse(self.add(mode="dedicated")["success"])
        self.assertEqual(self.services(), {})

    def test_an_environment_without_storage_refuses_it(self):
        with mock.patch.dict(os.environ):
            del os.environ["PAAS_S3_ENDPOINT"]
            self.assertFalse(self.add()["success"])
        self.assertEqual(self.services(), {})

    def test_apps_receive_the_settings_and_can_reach_the_storage(self):
        self.write({"s3": {"mode": "shared", "shared": SHARED}})
        docs = self.render()
        config = next(d for d in docs if d["metadata"]["name"] == "acme-s3-config")
        self.assertEqual(config["data"], {"S3_ENDPOINT": SHARED["endpoint"], "S3_REGION": "gra", "S3_BUCKET": SHARED["bucket"]})
        policy = next(d for d in docs if d["metadata"]["name"] == "allow-s3-egress")
        rule, = policy["spec"]["egress"]
        self.assertEqual(rule["ports"], [{"protocol": "TCP", "port": 443}])
        block = rule["to"][0]["ipBlock"]
        self.assertEqual(block["cidr"], "0.0.0.0/0")
        for private in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16"):
            self.assertIn(private, block["except"])

    def test_projects_without_storage_stay_closed(self):
        self.assertNotIn("allow-s3-egress", [d["metadata"]["name"] for d in self.render()])


if __name__ == "__main__":
    unittest.main()
