#!/usr/bin/env python3
"""Signed calls from GitHub, or from another CI, deploy one app and nothing else."""
import hashlib
import hmac
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))
for name in ("DATABASE_URL", "PAAS_OPERATION_STORE_BACKEND", "PAAS_CONTRACT_STORE_BACKEND"):
    os.environ.pop(name, None)

from paas_control_plane import app_hooks, app_operations, auth, operation_store, project_access, server  # noqa: E402

KEY = auth.derive_key("test-only")
OLD, NEW = ("ghcr.io/acme/api@sha256:" + letter * 64 for letter in "ab")
GIT = {"type": "git", "repo": "https://github.com/Acme/web.git", "ref": "main", "registry": "ghcr.io/acme"}


def push(**changes):
    return {"ref": "refs/heads/main", "after": "c" * 40, "deleted": False, "pusher": {"name": "octocat"},
            "repository": {"full_name": "acme/web", "pushed_at": int(time.time())}, **changes}


class QuietHandler(server.ControlPlaneHandler):
    def log_message(self, fmt, *args):
        pass


class HookCase(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        self.examples = self.root / "infra/platform-contract/examples"
        self.examples.mkdir(parents=True)
        self.contract("api", image=OLD)
        self.contract("web", image="ghcr.io/acme/web:1", source=GIT)
        env = mock.patch.dict(os.environ, {"PAAS_OPERATIONS_DIR": str(self.root / "operations")})
        env.start()
        self.addCleanup(env.stop)

    def contract(self, name, **fields):
        doc = {"name": name, "namespace": "project-acme", "port": 8080, "healthPath": "/", **fields}
        (self.examples / f"{name}.app.yaml").write_text(yaml.safe_dump(doc))

    def image(self, name="api"):
        return yaml.safe_load((self.examples / f"{name}.app.yaml").read_text())["image"]


class HttpCase(HookCase):
    """The accounts "operator" and "viewer" are a developer and a reader of the project acme."""

    def setUp(self):
        super().setUp()
        (self.examples / "acme.project.yaml").write_text(yaml.safe_dump({"name": "acme", "scope": "project", "apps": []}))
        for person, role in (("operator", "developer"), ("viewer", "reader")):
            project_access.remember(self.root, {"sub": person, "login": person, "name": "Ada"})
            project_access.add_member(self.root, "acme", person, role)
        for target, name, value in ((server, "ROOT_DIR", self.root), (QuietHandler, "auth_key", KEY)):
            patch = mock.patch.object(target, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)

    def call(self, method, path, body=None, headers=None, role=None):
        data = body if isinstance(body, bytes) else json.dumps(body or {}).encode()
        request = urllib.request.Request(f"http://127.0.0.1:{self.http.server_port}{path}", method=method,
                                         data=data if method == "POST" else None, headers=headers or {})
        if role:
            request.add_header("Authorization", "Bearer " + auth.issue_token(KEY, sub=role, name="Ada", roles=[role]))
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def create(self, app):
        status, body = self.call("POST", f"/v1/apps/{app}/hook", role="operator")
        self.assertEqual(status, 201, body)
        return body["secret"]

    def github(self, secret, payload, app="web", **headers):
        raw = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
        signature = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
        return self.call("POST", f"/v1/hooks/apps/{app}", raw, {"X-Hub-Signature-256": signature, **headers})

    def announce(self, secret, payload, app="api", at=None):
        raw, at = json.dumps(payload).encode(), str(int(time.time()) if at is None else at)
        signature = "sha256=" + hmac.new(secret.encode(), f"{at}.".encode() + raw, hashlib.sha256).hexdigest()
        return self.call("POST", f"/v1/hooks/apps/{app}", raw, {"X-Paas-Timestamp": at, "X-Paas-Signature": signature})

    def operations(self):
        return operation_store.list_operations_json(self.root)["operations"]


class HttpHooks(HttpCase):
    # --- who manages the address

    def test_only_a_person_who_deploys_can_create_or_remove_it(self):
        for path in ("/v1/apps/web/hook", "/v1/apps/web/hook/delete"):
            self.assertEqual(self.call("POST", path)[0], 401)
            self.assertEqual(self.call("POST", path, role="viewer")[0], 403)
        self.assertEqual(self.call("POST", "/v1/apps/unknown/hook", role="operator")[0], 404)

    def test_platform_apps_have_none(self):
        self.contract("paas-dashboard", image=OLD)
        self.assertEqual(self.call("POST", "/v1/apps/paas-dashboard/hook", role="operator")[0], 403)
        self.assertEqual(self.call("POST", "/v1/apps/paas-dashboard/hook", role="platform-admin")[0], 409)

    def test_the_secret_is_shown_once_and_never_stored(self):
        self.assertEqual(self.call("GET", "/v1/apps/web/hook", role="viewer")[1],
                         {"name": "web", "enabled": False, "accepts": "push"})
        secret = self.create("web")
        self.assertGreaterEqual(len(secret), 40)
        status, body = self.call("GET", "/v1/apps/web/hook", role="viewer")
        self.assertEqual((status, body["enabled"], body["createdBy"]), (200, True, "Ada"))
        stored = "".join(p.read_text() for p in (self.root / ".paas").rglob("*") if p.is_file())
        self.assertNotIn(secret, json.dumps(body) + stored)

    def test_a_new_secret_replaces_the_old_one_and_removal_closes_the_address(self):
        first = self.create("web")
        second = self.create("web")
        self.assertNotEqual(first, second)
        self.assertEqual(self.github(first, push())[0], 401)
        self.assertEqual(self.github(second, push())[0], 202)
        self.assertEqual(self.call("POST", "/v1/apps/web/hook/delete", role="operator")[0], 200)
        self.assertEqual(self.github(second, push(after="d" * 40))[0], 401)

    # --- what is refused

    def test_wrong_signatures_look_the_same_as_unknown_apps(self):
        secret = self.create("web")
        answers = [
            self.github("wrong", push()),
            self.github(secret, push(), app="unknown"),
            self.github(secret, push(), app="api"),
            self.github(secret, push(), app="..%2F..%2Fweb"),
            self.call("POST", "/v1/hooks/apps/web", push()),
            self.call("POST", "/v1/hooks/apps/web", push(), {"X-Hub-Signature-256": "sha256=é".encode().decode("latin-1")}),
        ]
        self.assertEqual({(status, json.dumps(body)) for status, body in answers},
                         {(401, '{"error": "invalid signature", "success": false}')})
        self.assertEqual(self.operations(), [])

    def test_the_secret_of_an_app_does_not_open_another(self):
        self.contract("web2", image="ghcr.io/acme/web:1", source=GIT)
        secret = self.create("web")
        self.create("web2")
        self.assertEqual(self.github(secret, push(), app="web2")[0], 401)

    def test_a_replayed_push_is_refused_even_with_another_delivery_id(self):
        secret, payload = self.create("web"), push()
        self.assertEqual(self.github(secret, payload, **{"X-GitHub-Delivery": "1"})[0], 202)
        self.assertEqual(self.github(secret, payload, **{"X-GitHub-Delivery": "2"})[0], 409)
        self.assertEqual(len(self.operations()), 1)

    def test_an_old_push_is_refused_since_its_trace_is_erased(self):
        old = push(repository={"full_name": "acme/web", "pushed_at": int(time.time()) - app_hooks.PUSH_MAX_AGE - 60})
        self.assertEqual(self.github(self.create("web"), old)[0], 401)

    def test_an_announcement_expires_and_works_once(self):
        secret = self.create("api")
        now = int(time.time())
        for at in (now - 400, now + 400, "soon"):
            self.assertEqual(self.announce(secret, {"image": NEW}, at=at)[0], 401, at)
        self.assertEqual(self.announce(secret, {"image": NEW}, at=now)[0], 202)
        self.assertEqual(self.announce(secret, {"image": NEW}, at=now)[0], 409)

    def test_a_call_that_could_not_be_recorded_can_be_sent_again(self):
        secret, payload = self.create("web"), push()
        with mock.patch.object(app_hooks, "create_operation_json", side_effect=OSError("disk")):
            self.assertEqual(self.github(secret, payload)[0], 500)
        self.assertEqual(self.github(secret, payload)[0], 202)

    def test_bodies_that_are_too_large_or_not_json(self):
        secret = self.create("web")
        with mock.patch.object(app_hooks, "MAX_BODY", 100):
            self.assertEqual(self.github(secret, push())[0], 413)
        status, body = self.github(secret, b"payload=%7B%7D")
        self.assertEqual(status, 400)
        self.assertIn("application/json", body["error"])

    # --- what is accepted

    def test_a_push_on_the_deployed_branch_builds_and_deploys(self):
        status, body = self.github(self.create("web"), push())
        self.assertEqual((status, body["accepted"]), (202, True))
        operation, = self.operations()
        self.assertEqual((operation["type"], operation["target"], operation["params"], operation["actorName"]),
                         ("app.release", {"name": "web"}, {"commit": "c" * 40}, "GitHub (octocat)"))
        self.assertEqual(body["operationId"], operation["operationId"])

    def test_other_events_are_acknowledged_without_a_deployment(self):
        secret = self.create("web")
        for payload in ({"zen": "Design for failure.", "hook": {}}, push(ref="refs/heads/feature"),
                        push(ref="refs/tags/v1"), push(deleted=True),
                        push(repository={"full_name": "acme/other", "pushed_at": int(time.time())})):
            status, body = self.github(secret, payload)
            self.assertEqual((status, body["accepted"]), (200, False), payload)
            self.assertTrue(body["reason"])
        self.assertEqual(self.operations(), [])

    def test_a_tag_can_be_followed(self):
        self.contract("web", image="ghcr.io/acme/web:1", source={**GIT, "ref": "stable"})
        self.assertEqual(self.github(self.create("web"), push(ref="refs/tags/stable"))[0], 202)

    def test_pushes_that_follow_each_other_share_the_waiting_build(self):
        secret = self.create("web")
        first = self.github(secret, push())[1]["operationId"]
        self.assertEqual(self.github(secret, push(after="d" * 40))[1]["operationId"], first)
        operation = operation_store.get_operation_json(self.root, first)
        operation["status"] = "running"
        (self.root / "operations" / f"{first}.json").write_text(json.dumps(operation))
        self.assertNotEqual(self.github(secret, push(after="e" * 40))[1]["operationId"], first)

    def test_only_a_pinned_image_of_the_same_repository_can_be_announced(self):
        secret = self.create("api")
        for image in ("ghcr.io/evil/api@" + NEW.split("@")[1], "ghcr.io/acme/api:2", NEW + "0", "", None, 3):
            self.assertEqual(self.announce(secret, {"image": image})[0], 400, image)
        self.assertEqual(self.operations(), [])
        self.assertEqual(self.announce(secret, {"image": NEW})[0], 202)
        operation, = self.operations()
        self.assertEqual((operation["type"], operation["params"]), ("app.release", {"image": NEW}))

    def test_an_app_built_from_git_does_not_take_an_image_nor_the_reverse(self):
        image = "ghcr.io/acme/web@" + NEW.split("@")[1]
        self.assertEqual(self.announce(self.create("web"), {"image": image}, app="web")[0], 400)
        self.assertEqual(self.github(self.create("api"), push(), app="api")[1]["accepted"], False)

    def test_the_last_call_is_visible(self):
        self.github(self.create("web"), push())
        self.assertTrue(self.call("GET", "/v1/apps/web/hook", role="viewer")[1]["lastCallAt"])


class Release(HookCase):
    def setUp(self):
        super().setUp()
        patch = mock.patch.object(app_operations, "_rollout_app", return_value={"success": True})
        self.rollout = patch.start()
        self.addCleanup(patch.stop)

    def run_release(self, app, params):
        return operation_store._execute_operation(self.root, "app.release", {"name": app}, params, "CI")

    def test_a_push_builds_before_it_deploys(self):
        with mock.patch.object(app_operations, "build_app_json", return_value={"success": True}) as build:
            self.assertTrue(self.run_release("web", {"commit": "c" * 40})["success"])
        build.assert_called_once_with(self.root, "web")
        self.rollout.assert_called_once()

    def test_a_failed_build_deploys_nothing(self):
        with mock.patch.object(app_operations, "build_app_json", return_value={"success": False, "output": "x"}):
            self.assertEqual(self.run_release("web", {})["phase"], "build")
        self.rollout.assert_not_called()

    def test_an_image_replaces_the_one_of_the_contract(self):
        with mock.patch.object(app_operations, "_validate_app", return_value=(0, "", "")):
            self.assertTrue(self.run_release("api", {"image": NEW})["success"])
        self.assertEqual(self.image(), NEW)

    def test_the_contract_is_kept_when_the_image_is_refused(self):
        with mock.patch.object(app_operations, "_validate_app", return_value=(1, "", "no")):
            self.assertFalse(self.run_release("api", {"image": NEW})["success"])
        # The operation can also be requested without the hook: same rule.
        self.assertIn("same repository", self.run_release("api", {"image": "ghcr.io/evil/x@" + NEW.split("@")[1]})["error"])
        self.assertEqual(self.image(), OLD)
        self.rollout.assert_not_called()

    def test_deleting_the_app_closes_its_address(self):
        app_hooks.create_hook(self.root, KEY, "api", "Ada")
        with mock.patch.object(app_operations, "_render_app", side_effect=lambda r, c, out, *o: (out.mkdir(parents=True), (0, "", ""))[1]), \
                mock.patch.object(app_operations, "run_kubectl", return_value=(0, "", "")):
            self.assertTrue(app_operations.delete_app_json(self.root, "api")["success"])
        self.assertFalse(app_hooks.hook_status_json(self.root, "api")["enabled"])


if __name__ == "__main__":
    unittest.main()
