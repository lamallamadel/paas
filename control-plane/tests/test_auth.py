#!/usr/bin/env python3
"""Authentication and authorization at the control-plane HTTP boundary."""
import json
import os
import re
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from unittest import mock
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))

from paas_control_plane import auth, project_access, server as server_module  # noqa: E402
from paas_control_plane.server import ControlPlaneHandler, configure_auth  # noqa: E402

SECRET = "test-secret"


class QuietHandler(ControlPlaneHandler):
    def log_message(self, fmt, *args):
        pass


class HttpAuthTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        os.environ["PAAS_OPERATIONS_DIR"] = cls.tmp.name
        root = Path(cls.tmp.name) / "root"
        examples = root / "infra/platform-contract/examples"
        examples.mkdir(parents=True)
        (examples / "demo.project.yaml").write_text("name: demo\napps: []\n")
        (examples / "demo.app.yaml").write_text("name: demo\nnamespace: project-demo\n")
        cls.root = mock.patch.object(server_module, "ROOT_DIR", root)
        cls.root.start()
        # The accounts "operator" and "viewer" are a developer and a reader of the project demo.
        for person, role in (("operator", "developer"), ("viewer", "reader")):
            project_access.remember(root, {"sub": person, "login": person})
            project_access.add_member(root, "demo", person, role)
        os.environ.pop("PAAS_OPERATION_STORE_BACKEND", None)
        QuietHandler.auth_key = auth.derive_key(SECRET)
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.root.stop()
        cls.server.shutdown()
        cls.server.server_close()
        cls.tmp.cleanup()

    def request(self, method, path, roles=None, body=None, token=None):
        if roles is not None:
            token = auth.issue_token(auth.derive_key(SECRET), sub=(roles or ["none"])[0], name="Test User", roles=roles)
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.server.server_port}{path}", method=method,
            data=json.dumps(body or {}).encode() if method == "POST" else None)
        if token:
            request.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def assert_status(self, expected, *args, **kwargs):
        status, payload = self.request(*args, **kwargs)
        self.assertEqual(status, expected, payload)
        return payload

    def test_health_is_public(self):
        self.assert_status(200, "GET", "/health")

    def test_requests_without_token_are_rejected(self):
        self.assert_status(401, "GET", "/v1/operations")
        self.assert_status(401, "POST", "/v1/apps/demo/delete")

    def test_invalid_tokens_are_rejected(self):
        key = auth.derive_key(SECRET)
        now = int(time.time())
        admin = {"sub": "u", "name": None, "roles": ["platform-admin"]}
        head, claims, _ = auth.issue_token(key, **admin).split(".")
        unsigned = auth.b64encode(b'{"alg":"none"}')
        cases = {
            "garbage": "a.b.c",
            "other key": auth.issue_token(auth.derive_key("other"), **admin),
            "raw shared secret as key": auth.issue_token(SECRET.encode(), **admin),
            "expired": auth.issue_token(key, now=now - 3600, **admin),
            "from the future": auth.issue_token(key, now=now + 3600, **admin),
            "stripped signature": f"{head}.{claims}.",
            "alg none": f"{unsigned}.{claims}.",
            "too long lived": auth.issue_token(key, ttl=86400, **admin),
        }
        for name, token in cases.items():
            with self.subTest(name):
                self.assert_status(401, "GET", "/v1/operations", token=token)

    def test_unknown_roles_grant_nothing(self):
        self.assert_status(403, "GET", "/v1/operations", roles=["root"])

    def test_viewer_reads_but_cannot_change(self):
        self.assert_status(200, "GET", "/v1/operations", roles=["viewer"])
        self.assert_status(403, "POST", "/v1/apps/demo/deploy", roles=["viewer"])
        self.assert_status(403, "GET", "/v1/apps/demo/logs", roles=["viewer"])

    def test_operator_deploys_but_cannot_delete(self):
        self.assert_status(202, "POST", "/v1/apps/demo/deploy", roles=["operator"])
        self.assert_status(403, "POST", "/v1/apps/demo/delete", roles=["operator"])
        self.assert_status(202, "POST", "/v1/apps/demo/delete", roles=["platform-admin"])

    def test_rollback_needs_the_right_to_deploy_and_a_revision(self):
        path = "/v1/apps/demo/rollback"
        self.assert_status(403, "POST", path, roles=["viewer"], body={"revision": 1})
        for revision in (None, "1", 0, True):
            with self.subTest(revision):
                self.assert_status(400, "POST", path, roles=["operator"], body={"revision": revision})
        created = self.assert_status(202, "POST", path, roles=["operator"], body={"revision": 1})
        self.assertEqual((created["type"], created["params"]), ("app.rollback", {"revision": 1}))
        self.assert_status(404, "POST", "/v1/apps/redis/rollback", roles=["operator"], body={"revision": 1})

    def test_viewer_lists_the_revisions(self):
        listed = self.assert_status(200, "GET", "/v1/apps/demo/revisions", roles=["viewer"])
        self.assertEqual(listed["revisions"], [])

    def test_generic_operation_uses_the_permission_of_its_type(self):
        delete = {"type": "app.delete", "target": {"name": "demo"}}
        self.assert_status(403, "POST", "/v1/operations", roles=["operator"], body=delete)
        self.assert_status(202, "POST", "/v1/operations", roles=["platform-admin"], body=delete)

    def test_unknown_operation_type_is_refused(self):
        for body in ({"type": "x"}, {"type": ["app.deploy"]}, {}):
            with self.subTest(body):
                self.assert_status(400, "POST", "/v1/operations", roles=["platform-admin"], body=body)

    def test_run_and_reconcile_are_admin_only(self):
        for path in ("/v1/operations/op_x/run", "/v1/operations/reconcile"):
            with self.subTest(path):
                self.assert_status(403, "POST", path, roles=["operator"])

    def test_platform_resources_are_admin_only(self):
        cases = [
            ("/v1/apps/redis/deploy", {}),
            ("/v1/projects/dashboard/deploy", {}),
            ("/v1/projects/dashboard/services", {"serviceType": "redis"}),
            ("/v1/apps/contract", {"name": "redis"}),
            ("/v1/projects", {"name": "dashboard"}),
            ("/v1/operations", {"type": "app.deploy", "target": {"appName": "redis"}}),
            ("/v1/operations", {"type": "app.deploy", "params": {"name": "redis"}}),
        ]
        for path, body in cases:
            with self.subTest(path=path, body=body):
                self.assertIn(self.request("POST", path, roles=["operator"], body=body)[0], (403, 404))
        self.assert_status(202, "POST", "/v1/apps/redis/deploy", roles=["platform-admin"])

    def test_file_path_overrides_are_admin_only(self):
        cases = [
            ("/v1/apps/contract", {"name": "demo", "outputPath": "x.yaml"}),
            ("/v1/projects/demo/apps", {"appRef": "demo.app.yaml", "projectPath": "x.yaml"}),
            ("/v1/operations", {"type": "project.app.addRef", "target": {"name": "demo"},
                                "params": {"appRef": "demo.app.yaml", "projectPath": "x.yaml"}}),
        ]
        for path, body in cases:
            with self.subTest(path):
                self.assert_status(403, "POST", path, roles=["operator"], body=body)

    def test_operation_records_the_verified_actor(self):
        created = self.assert_status(
            202, "POST", "/v1/apps/demo/deploy", roles=["operator"], body={"actor": "forged"})
        self.assertEqual(created["actor"], "operator")
        stored = self.assert_status(200, "GET", f"/v1/operations/{created['operationId']}", roles=["viewer"])
        self.assertEqual((stored["actor"], stored["actorName"]), ("operator", "Test User"))

    def test_unknown_route_is_not_found(self):
        self.assert_status(404, "GET", "/v1/nope", roles=["platform-admin"])


class ConfigurationTest(unittest.TestCase):
    def test_refuses_to_start_without_secret(self):
        with self.assertRaises(SystemExit):
            configure_auth("0.0.0.0", {})

    def test_disabled_mode_is_limited_to_loopback(self):
        disabled = {"PAAS_CONTROL_PLANE_AUTH_MODE": "disabled"}
        self.assertIsNone(configure_auth("127.0.0.1", disabled))
        with self.assertRaises(SystemExit):
            configure_auth("0.0.0.0", disabled)

    def test_role_permissions_match_the_dashboard(self):
        source = (ROOT / "dashboard/src/lib/permissions.ts").read_text()
        block = source.split("ROLE_PERMISSIONS", 1)[1].split("};", 1)[0]
        dashboard = {
            role.strip('"'): set(re.findall(r'"([a-z]+:[a-z]+)"', permissions))
            for role, permissions in re.findall(r'^  ("?[a-z-]+"?): \[(.*?)\]', block, re.S | re.M)
        }
        self.assertEqual(dashboard, {role: set(p) for role, p in auth.ROLE_PERMISSIONS.items()})


if __name__ == "__main__":
    unittest.main()
