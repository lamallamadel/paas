#!/usr/bin/env python3
"""Who changed what: every attempt to modify something through the control plane is kept."""
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))

from paas_control_plane import audit_log, auth, project_access, server  # noqa: E402


class Handler(server.ControlPlaneHandler):
    auth_key = auth.derive_key("test-secret")

    def log_message(self, fmt, *args):
        pass


class Audit(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        examples = self.root / "infra/platform-contract/examples"
        examples.mkdir(parents=True)
        (examples / "shop.project.yaml").write_text("name: shop\napps: []\n")
        (examples / "shop.app.yaml").write_text("name: shop\nnamespace: project-shop\n")
        for person, role in (("operator", "developer"), ("viewer", "reader")):
            project_access.remember(self.root, {"sub": person, "login": person})
            project_access.add_member(self.root, "shop", person, role)
        patch = mock.patch.object(server, "ROOT_DIR", self.root)
        patch.start()
        self.addCleanup(patch.stop)
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)

    def call(self, method, path, role=None, body=None):
        request = urllib.request.Request(f"http://127.0.0.1:{self.http.server_port}{path}", method=method,
                                         data=json.dumps(body or {}).encode() if method == "POST" else None)
        if role:
            request.add_header("Authorization", "Bearer " + auth.issue_token(
                Handler.auth_key, sub=role, name="Ada", roles=[role]))
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def entries(self):
        status, payload = self.call("GET", "/v1/audit", "auditor")
        self.assertEqual(status, 200, payload)
        return payload["entries"]

    def test_a_refusal_is_kept_with_its_author(self):
        self.assertEqual(self.call("POST", "/v1/apps/shop/delete", "viewer")[0], 403)
        [entry] = self.entries()
        self.assertEqual((entry["actorId"], entry["actorName"], entry["roles"]), ("viewer", "Ada", ["viewer"]))
        self.assertEqual((entry["action"], entry["target"], entry["outcome"]), ("app.delete", "shop", "refused"))

    def test_a_change_that_fails_is_kept(self):
        self.assertEqual(self.call("POST", "/v1/apps/absent/hook", "platform-admin")[0], 404)
        [entry] = self.entries()
        self.assertEqual((entry["action"], entry["target"], entry["outcome"]), ("app.hook.create", "absent", "failed"))

    def test_an_accepted_change_is_kept(self):
        self.assertEqual(self.call("POST", "/v1/projects/shop/services/redis/attach", "operator", {"appName": "x"})[0], 202)
        [entry] = self.entries()
        self.assertEqual((entry["action"], entry["target"], entry["outcome"]), ("project.service.attach", "shop", "accepted"))

    def test_the_content_of_the_request_is_never_kept(self):
        self.call("POST", "/v1/apps/contract", "viewer", {"name": "shop", "env": {"TOKEN": "very-secret"}})
        self.assertNotIn("very-secret", json.dumps(self.entries()))

    def test_reading_and_checking_are_not_kept(self):
        self.call("GET", "/v1/operations", "viewer")
        self.call("POST", "/v1/contracts/validate", "auditor", {"yaml": "a: 1"})
        self.call("POST", "/v1/apps/shop/delete")  # no identity: anyone could fill the log
        self.assertEqual(self.entries(), [])

    def test_only_those_who_diagnose_can_read_it(self):
        self.assertEqual(self.call("GET", "/v1/audit", "viewer")[0], 403)

    def test_a_storage_failure_does_not_hide_the_answer(self):
        with mock.patch.object(audit_log, "_write", side_effect=OSError("disk full")):
            self.assertEqual(self.call("POST", "/v1/apps/shop/delete", "viewer")[0], 403)

    def test_an_attempt_on_the_project_of_others_is_a_refusal(self):
        self.assertEqual(self.call("POST", "/v1/apps/absent/delete", "operator")[0], 404)
        self.assertEqual(self.entries()[0]["outcome"], "refused")

    def test_most_recent_first_and_limited(self):
        for name in ("a", "b", "c"):
            self.call("POST", f"/v1/apps/{name}/delete", "viewer")
        self.assertEqual([entry["target"] for entry in self.entries()], ["c", "b", "a"])
        self.assertEqual(len(self.call("GET", "/v1/audit?limit=2", "auditor")[1]["entries"]), 2)
        self.assertEqual(self.call("GET", "/v1/audit?limit=x", "auditor")[0], 400)

    def test_old_entries_are_removed(self):
        audit_log.record(self.root, {"action": "old"}, now="2020-01-01T00:00:00+00:00")
        audit_log.record(self.root, {"action": "new"})
        self.assertEqual([entry["action"] for entry in audit_log.recent(self.root, 10)], ["new"])


if __name__ == "__main__":
    unittest.main()
