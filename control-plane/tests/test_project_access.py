#!/usr/bin/env python3
"""Each person only sees and changes the projects where they are a member (ADR-0019)."""
import json
import os
import re
import sys
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_deploy_hooks import GIT, KEY, ROOT, HttpCase  # noqa: E402

from paas_control_plane import app_operations, auth, operation_store, project_access, project_operations, server  # noqa: E402

# Each person: the role of the account. Their role in "acme" comes from the members.
PEOPLE = {"root": "platform-admin", "audit": "auditor", "olga": "operator", "dev": "viewer", "rita": "viewer",
          "eve": "operator", "newbie": "viewer"}
IN_ACME = {"olga": "owner", "dev": "developer", "rita": "reader"}


class Access(HttpCase):
    def setUp(self):
        super().setUp()
        self.project("acme")
        self.project("other")
        self.contract("theirs", namespace="project-other", image="nginx:1.27")
        self.contract("alone", namespace="project-alone", image="nginx:1.27")
        for person in PEOPLE:
            self.ask(person, "GET", "/v1/projects")
        for person, role in IN_ACME.items():
            project_access.add_member(self.root, "acme", person, role)
        project_access.add_member(self.root, "other", "eve", "owner")

    def project(self, name, **fields):
        doc = {"name": name, "scope": "project", "apps": [], **fields}
        (self.examples / f"{name}.project.yaml").write_text(yaml.safe_dump(doc))

    def ask(self, person, method, path, body=None, roles=None):
        token = auth.issue_token(KEY, sub=f"id-{person}", name=person.title(), login=person,
                                 roles=[PEOPLE[person]] if roles is None else roles)
        request = urllib.request.Request(f"http://127.0.0.1:{self.http.server_port}{path}", method=method,
                                         data=json.dumps(body or {}).encode() if method == "POST" else None,
                                         headers={"Authorization": f"Bearer {token}"})
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def status(self, *args, **kwargs):
        return self.ask(*args, **kwargs)[0]

    def finish(self, body):
        return operation_store.run_operation_json(self.root, body["operationId"])

    # --- every route

    READS = {  # route: who may read it in the project acme
        "/v1/apps/api": "reader", "/v1/apps/api/status": "reader", "/v1/apps/api/health": "reader",
        "/v1/apps/api/metrics": "reader", "/v1/apps/api/metrics-series": "reader", "/v1/apps/api/charts": "reader", "/v1/apps/api/revisions": "reader",
        "/v1/apps/api/hook": "reader", "/v1/apps/api/connections": "reader", "/v1/apps/api/manifests": "reader",
        "/v1/apps/api/events": "developer", "/v1/apps/api/doctor": "developer", "/v1/apps/api/diff": "developer",
        "/v1/apps/api/logs": "developer", "/v1/apps/api/build": "developer",
        "/v1/projects/acme": "reader", "/v1/projects/acme/status": "reader", "/v1/projects/acme/events": "reader",
        "/v1/projects/acme/topology": "reader", "/v1/projects/acme/members": "reader",
        "/v1/projects/acme/services/redis": "reader",
        "/v1/projects/acme/doctor": "developer", "/v1/projects/acme/diff": "developer",
    }
    WRITES = {
        "/v1/apps/api/build": "developer", "/v1/apps/api/deploy": "developer", "/v1/apps/api/rollback": "developer",
        "/v1/apps/api/restart": "developer", "/v1/apps/api/refresh": "developer", "/v1/apps/api/delete": "owner",
        "/v1/apps/api/settings": "developer",
        "/v1/apps/api/secrets": "developer", "/v1/apps/api/secrets/delete": "developer",
        "/v1/apps/api/hook": "developer", "/v1/apps/api/hook/delete": "developer",
        "/v1/projects/acme/deploy": "developer", "/v1/projects/acme/delete": "owner",
        "/v1/projects/acme/apps": "developer", "/v1/projects/acme/services": "developer",
        "/v1/projects/acme/services/redis": "developer", "/v1/projects/acme/services/redis/attach": "developer",
        "/v1/projects/acme/services/redis/detach": "developer", "/v1/projects/acme/themes/preview": "reader",
        "/v1/projects/acme/members": "owner", "/v1/projects/acme/members/delete": "owner",
    }

    def test_each_route_follows_the_role_in_the_project(self):
        rank = ["reader", "developer", "owner"]
        with mock.patch.object(server.ControlPlaneHandler, "answer_read", lambda self, path: self.write_json(200, {})), \
                mock.patch.object(server.ControlPlaneHandler, "answer_post", lambda self, path: self.write_json(200, {})):
            for method, routes in (("GET", self.READS), ("POST", self.WRITES)):
                for path, needed in routes.items():
                    for person, role in IN_ACME.items():
                        with self.subTest(f"{method} {path} {role}"):
                            expected = 200 if rank.index(role) >= rank.index(needed) else 403
                            self.assertEqual(self.status(person, method, path), expected)
                    with self.subTest(f"{method} {path} others"):
                        # A stranger does not even learn that it exists.
                        self.assertEqual(self.status("eve", method, path), 404)
                        self.assertEqual(self.status("root", method, path), 200)
                        self.assertEqual(self.status("audit", method, path), 200 if needed == "reader" or method == "GET" else 403)

    def test_no_route_was_forgotten(self):
        """A new route must be added above, or to the ones that do not belong to a project."""
        paths = yaml.safe_load((ROOT / "control-plane/openapi.yaml").read_text())["paths"]
        elsewhere = {"/health", "/metrics", "/v1/operations", "/v1/operations/{operationId}", "/v1/operations/{operationId}/run",
                     "/v1/operations/reconcile", "/v1/audit", "/v1/access", "/v1/apps", "/v1/projects", "/v1/apps/contract",
                     "/v1/contracts/validate", "/v1/platform/actions/restart", "/v1/hooks/apps/{appName}"}
        fill = {"serviceType": "redis"}
        for path, methods in paths.items():
            if path in elsewhere or path.startswith("/v1/platform/"):
                continue
            real = re.sub(r"\{(\w+)\}", lambda m: fill.get(m[1], "acme" if path.startswith("/v1/projects") else "api"), path)
            for method in {"get", "post"} & set(methods):
                with self.subTest(f"{method} {path}"):
                    self.assertIn(real, self.READS if method == "get" else self.WRITES)

    # --- lists

    def test_lists_only_show_the_projects_of_the_person(self):
        def seen(person):
            projects = {item["projectName"] for item in self.ask(person, "GET", "/v1/projects")[1]["items"]}
            return projects, {item["name"] for item in self.ask(person, "GET", "/v1/apps")[1]["items"]}
        self.assertEqual(seen("rita"), ({"acme"}, {"api", "web"}))
        self.assertEqual(seen("eve"), ({"other"}, {"theirs"}))
        self.assertEqual(seen("newbie"), (set(), set()))
        for person in ("root", "audit"):
            self.assertEqual(seen(person), ({"acme", "other"}, {"api", "web", "theirs", "alone"}))

    def test_an_app_without_a_project_is_for_the_platform_only(self):
        self.assertEqual(self.status("olga", "GET", "/v1/apps/alone"), 404)
        self.assertEqual(self.status("olga", "POST", "/v1/apps/alone/deploy"), 404)
        self.assertEqual(self.status("audit", "GET", "/v1/apps/alone/revisions"), 200)

    def test_the_infrastructure_is_for_the_platform_only(self):
        for person in ("olga", "dev", "rita", "eve"):
            self.assertEqual(self.status(person, "GET", "/v1/platform/database"), 403)

    def test_a_token_without_a_known_role_sees_nothing(self):
        for path in ("/v1/projects", "/v1/apps", "/v1/operations", "/v1/audit", "/v1/access", "/v1/projects/acme"):
            self.assertIn(self.status("olga", "GET", path, roles=["root"]), (403, 404), path)

    def test_operations_and_audit_follow_the_project(self):
        mine = self.ask("dev", "POST", "/v1/apps/api/deploy")[1]["operationId"]
        theirs = self.ask("eve", "POST", "/v1/apps/theirs/deploy")[1]["operationId"]

        def listed(person):
            return {item["operationId"] for item in self.ask(person, "GET", "/v1/operations")[1]["operations"]}
        self.assertEqual((listed("rita"), listed("eve"), listed("audit")), ({mine}, {theirs}, {mine, theirs}))
        self.assertEqual((listed("newbie"), self.ask("rita", "GET", "/v1/operations")[1]["total"]), (set(), 1))
        self.assertEqual(self.status("rita", "GET", f"/v1/operations/{mine}"), 200)
        self.assertEqual(self.status("rita", "GET", f"/v1/operations/{theirs}"), 404)

        entries = self.ask("olga", "GET", "/v1/audit")[1]["entries"]
        self.assertEqual({entry["target"] for entry in entries}, {"api"})
        self.assertEqual(self.status("dev", "GET", "/v1/audit"), 403)
        self.assertEqual({e["target"] for e in self.ask("audit", "GET", "/v1/audit")[1]["entries"]}, {"api", "theirs"})

    def test_a_person_follows_the_creation_and_deletion_they_asked_for(self):
        # The project has no member yet, or no longer: the page waits for the end of the operation.
        created = self.ask("eve", "POST", "/v1/projects", {"name": "mine"})[1]["operationId"]
        deleted = self.ask("olga", "POST", "/v1/projects/acme/delete", {"purge": True})[1]["operationId"]
        project_access.project_deleted(self.root, "acme")
        self.assertEqual(self.status("eve", "GET", f"/v1/operations/{created}"), 200)
        self.assertEqual(self.status("olga", "GET", f"/v1/operations/{deleted}"), 200)
        for person, operation in (("olga", created), ("eve", deleted), ("dev", deleted)):
            self.assertEqual(self.status(person, "GET", f"/v1/operations/{operation}"), 404)

    # --- ways around

    def test_a_generic_operation_follows_its_target(self):
        def ask(person, kind, target, **params):
            return self.status(person, "POST", "/v1/operations", {"type": kind, "target": target, "params": params})
        self.assertEqual(ask("dev", "app.deploy", {"name": "api"}), 202)
        self.assertEqual(ask("dev", "app.deploy", {"name": "theirs"}), 404)
        self.assertEqual(ask("dev", "app.deploy", {}, name="theirs"), 404)
        self.assertEqual(ask("dev", "app.delete", {"name": "api"}), 403)
        self.assertEqual(ask("dev", "project.deploy", {"name": "other"}), 404)
        self.assertEqual(ask("dev", "platform.restart", {"name": "redis"}), 403)

    def test_an_app_cannot_be_created_in_the_project_of_others(self):
        # Its namespace gives access to the secrets: this is what decides.
        for body in ({"name": "spy", "namespace": "project-other"}, {"name": "spy", "projectName": "other"},
                     {"name": "spy", "projectName": "acme", "namespace": "project-other"},
                     {"name": "other"}, {"name": "spy"}, {"name": "spy", "namespace": "platform-shared"},
                     {"name": "spy", "namespace": ["project-other"], "projectName": "acme"}):
            with self.subTest(body):
                self.assertIn(self.status("dev", "POST", "/v1/apps/contract", {**body, "write": True}), (400, 403, 404))
                self.assertFalse((self.examples / f"{body['name']}.app.yaml").exists())
        with mock.patch.object(server, "create_app_contract", side_effect=ValueError("reached")):
            status, body = self.ask("dev", "POST", "/v1/apps/contract", {"name": "mine", "projectName": "acme"})
            self.assertEqual((status, body["error"]), (400, "reached"))
            self.assertEqual(self.status("rita", "POST", "/v1/apps/contract", {"name": "mine", "projectName": "acme"}), 403)

    def test_a_project_cannot_take_the_app_of_another(self):
        path = "infra/platform-contract/examples/"
        for ref in (f"{path}theirs.app.yaml", "theirs.app.yaml", f"{path}../examples/theirs.app.yaml", f"{path}alone.app.yaml",
                    f"{path}missing.app.yaml", f"{path}other.project.yaml", 3):
            with self.subTest(ref):
                self.assertEqual(self.status("dev", "POST", "/v1/projects/acme/apps", {"appRef": ref, "write": True}), 404)
                self.assertEqual(self.status("dev", "POST", "/v1/operations", {
                    "type": "project.app.addRef", "target": {"name": "acme"}, "params": {"appRef": ref}}), 404)
        for ref in (f"{path}api.app.yaml", str(self.examples / "api.app.yaml")):
            self.assertEqual(self.status("dev", "POST", "/v1/projects/acme/apps", {"appRef": ref, "asOperation": True}), 202)

    def test_a_contract_file_can_only_be_read_by_an_administrator(self):
        body = {"kind": "app", "path": "infra/platform-contract/examples/theirs.app.yaml"}
        self.assertEqual(self.status("dev", "POST", "/v1/contracts/validate", body), 403)

    # --- projects

    def test_who_creates_a_project_owns_it(self):
        self.assertEqual(self.status("dev", "POST", "/v1/projects", {"name": "mine"}), 403)
        status, body = self.ask("eve", "POST", "/v1/projects", {"name": "mine"})
        self.assertEqual(status, 202)
        self.assertEqual(self.status("eve", "GET", "/v1/projects/mine/members"), 404)
        self.assertEqual(self.finish(body)["status"], "succeeded")
        self.assertEqual([(m["login"], m["role"]) for m in self.ask("eve", "GET", "/v1/projects/mine/members")[1]["members"]],
                         [("eve", "owner")])

    def test_a_new_project_cannot_take_what_exists(self):
        # "alone" is an app without a project: a project of that name would share its namespace.
        for name in ("acme", "alone"):
            self.assertEqual(self.status("eve", "POST", "/v1/projects", {"name": name}), 409)
            self.assertEqual(self.status("eve", "POST", "/v1/operations", {"type": "project.create", "target": {"name": name}}), 409)
        # Asked twice before the first one is done: the second does not become an owner.
        first, second = (self.ask(p, "POST", "/v1/projects", {"name": "race"})[1] for p in ("eve", "olga"))
        self.finish(first), self.finish(second)
        self.assertEqual(self.status("olga", "GET", "/v1/projects/race/members"), 404)

    def test_a_deleted_project_leaves_nothing_to_the_next_one(self):
        old = self.ask("dev", "POST", "/v1/projects/acme/deploy")[1]["operationId"]
        with mock.patch.object(project_operations, "run_kubectl", return_value=(0, "", "")), \
                mock.patch.object(project_operations, "_render_project", side_effect=lambda _r, _p, out: (out.mkdir(parents=True), (0, "", ""))[1]):
            project_operations.delete_project_json(self.root, "acme", purge=True)
        for name in ("api", "web"):
            self.assertFalse((self.examples / f"{name}.app.yaml").exists(), name)
        self.assertEqual(self.finish(self.ask("eve", "POST", "/v1/projects", {"name": "acme"})[1])["status"], "succeeded")
        self.assertEqual(self.status("olga", "GET", "/v1/projects/acme"), 404)
        self.assertNotIn(old, [o["operationId"] for o in self.ask("eve", "GET", "/v1/operations")[1]["operations"]])
        self.assertEqual(self.status("eve", "GET", f"/v1/operations/{old}"), 404)

    # --- members

    def test_an_owner_manages_the_members(self):
        def change(login, role, person="olga"):
            return self.ask(person, "POST", "/v1/projects/acme/members", {"login": login, "role": role})
        status, body = change("newbie", "reader")
        self.assertEqual(status, 200, body)
        self.assertIn({"id": "id-newbie", "login": "newbie", "name": "Newbie", "role": "reader"}, body["members"])
        self.assertEqual(self.status("newbie", "GET", "/v1/projects/acme/members"), 200)
        self.assertEqual(change("Newbie", "developer")[0], 200)  # same person, other role
        self.assertEqual(self.status("newbie", "POST", "/v1/apps/api/deploy"), 202)
        self.assertEqual(self.status("olga", "POST", "/v1/projects/acme/members/delete", {"id": "id-newbie"}), 200)
        self.assertEqual(self.status("newbie", "POST", "/v1/apps/api/deploy"), 404)

        self.assertEqual(change("nobody", "reader")[0], 404)
        for login, role in (("rita", "admin"), ("rita", None), (3, "reader"), ("", "reader")):
            self.assertEqual(change(login, role)[0], 400)
        self.assertEqual(self.status("olga", "POST", "/v1/projects/acme/members/delete", {"id": "id-eve"}), 404)
        self.assertEqual(self.status("root", "POST", "/v1/projects/nope/members", {"login": "rita", "role": "reader"}), 404)

    def test_a_project_keeps_an_owner(self):
        remove = ("POST", "/v1/projects/acme/members/delete", {"id": "id-olga"})
        lower = ("POST", "/v1/projects/acme/members", {"login": "olga", "role": "reader"})
        for person in ("olga", "root"):
            self.assertEqual(self.status(person, *remove), 409)
            self.assertEqual(self.status(person, *lower), 409)
        self.assertEqual(self.status("olga", "POST", "/v1/projects/acme/members", {"login": "dev", "role": "owner"}), 200)
        self.assertEqual(self.status("dev", *remove), 200)

    def test_the_projects_of_the_platform_have_no_member(self):
        self.project("dashboard")
        self.assertEqual(self.status("root", "POST", "/v1/projects/dashboard/members", {"login": "dev", "role": "owner"}), 403)

    def test_a_change_of_member_is_in_the_audit(self):
        self.ask("olga", "POST", "/v1/projects/acme/members", {"login": "newbie", "role": "reader"})
        entry = self.ask("olga", "GET", "/v1/audit")[1]["entries"][0]
        self.assertEqual((entry["action"], entry["target"], entry["outcome"]), ("project.member.set", "acme", "accepted"))

    def test_the_dashboard_can_ask_what_is_allowed(self):
        def allowed(person, query=""):
            return self.ask(person, "GET", f"/v1/access{query}")[1]
        self.assertEqual(allowed("dev", "?app=api")["project"], "acme")
        self.assertIn("apps:deploy", allowed("dev", "?app=api")["permissions"])
        self.assertNotIn("apps:delete", allowed("dev", "?project=acme")["permissions"])
        self.assertIn("members:manage", allowed("olga", "?project=acme")["permissions"])
        for query in ("?app=theirs", "?project=other", "?app=missing"):
            self.assertEqual(allowed("dev", query), {"success": True, "project": None, "role": None, "permissions": []})
        self.assertEqual(allowed("rita")["permissions"], [])
        self.assertEqual(allowed("olga")["permissions"], ["audit:read", "projects:create"])
        self.assertIn("platform:restart", allowed("root")["permissions"])

    # --- credentials of the platform

    def test_the_first_build_of_a_source_needs_an_administrator(self):
        """A build uses the GitHub and registry accounts of the platform."""
        built = []
        def run(_root, args, **_):
            built.append(args)
            return 0, "build succeeded: ghcr.io/acme/web:2", ""
        def build(person):
            return self.finish(self.ask(person, "POST", "/v1/apps/web/build")[1])
        with mock.patch.object(app_operations, "_run_local", run):
            refused = build("dev")
            self.assertEqual((refused["status"], built), ("failed", []))
            self.assertIn("administrator", refused["error"])
            self.assertEqual(build("root")["status"], "succeeded")
            self.assertEqual(build("dev")["status"], "succeeded")
            for change in ({"repo": "https://github.com/acme/private.git"}, {"registry": "ghcr.io/acme/paas-dashboard"}):
                self.contract("web", image="ghcr.io/acme/web:1", source={**GIT, **change})
                self.assertEqual(build("dev")["status"], "failed")
        self.assertEqual(len(built), 2)


if __name__ == "__main__":
    unittest.main()
