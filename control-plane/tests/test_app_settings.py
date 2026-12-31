#!/usr/bin/env python3
"""Image, variables, instances and address of an app, changed from the dashboard."""
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_deploy_hooks import GIT, NEW, OLD, ROOT, HttpCase  # noqa: E402

from paas_control_plane import app_settings  # noqa: E402
from paas_control_plane.contract_validation import validate_contract_yaml  # noqa: E402

SECRET = {"name": "API_KEY", "valueFrom": {"secretKeyRef": {"name": "paas-app-secrets", "key": "api.API_KEY.1"}}}


class Settings(HttpCase):
    def setUp(self):
        super().setUp()
        self.contract("api", image=OLD, replicas=1, ingress={"host": "api.dev.local", "className": "traefik"},
                      env=[{"name": "MODE", "value": "test"}, SECRET], resources={"limits": {"cpu": "1"}})
        patch = mock.patch.object(app_settings, "contract_error", lambda _root, doc: self.validate(doc))
        patch.start()
        self.addCleanup(patch.stop)

    def validate(self, doc):
        result = validate_contract_yaml(yaml.safe_dump(doc), "app", ROOT)
        return None if result.valid else result.errors[0]

    def change(self, app="api", role="operator", **changes):
        return self.call("POST", f"/v1/apps/{app}/settings", changes, role=role)

    def doc(self, app="api"):
        return yaml.safe_load((self.examples / f"{app}.app.yaml").read_text())

    def refused(self, code, app="api", **changes):
        before = self.doc(app)
        status, body = self.change(app, **changes)
        self.assertEqual((status, body.get("code")), (400, code), body)
        self.assertEqual(self.doc(app), before)

    def test_all_at_once_and_nothing_else(self):
        before = self.doc()
        status, body = self.change(image=NEW, replicas=3, host="shop.example.com", variables={"MODE": "live", "LEVEL": ""})
        self.assertEqual((status, body["changed"]), (200, ["image", "replicas", "host", "variables"]), body)
        self.assertEqual(self.doc(), {**before, "image": NEW, "replicas": 3,
                                      "ingress": {"host": "shop.example.com", "className": "traefik"},
                                      "env": [{"name": "MODE", "value": "live"}, SECRET, {"name": "LEVEL", "value": ""}]})

    def test_one_change_keeps_the_rest(self):
        before = self.doc()
        self.assertEqual(self.change(replicas=2)[0], 200)
        self.assertEqual(self.doc(), {**before, "replicas": 2})

    def test_the_same_values_change_nothing(self):
        with mock.patch.object(app_settings, "save_app_contract") as save:
            status, body = self.change(image=OLD, replicas=1, host="api.dev.local", variables={"MODE": "test"})
        self.assertEqual((status, body["changed"]), (200, []))
        save.assert_not_called()

    def test_a_variable_is_removed(self):
        self.assertEqual(self.change(variables={"MODE": None})[0], 200)
        self.assertEqual(self.doc()["env"], [SECRET])
        self.refused("variable", variables={"MODE": None})

    def test_a_secret_is_never_replaced_by_a_visible_value(self):
        self.refused("secret", variables={"API_KEY": "visible"})
        self.refused("secret", variables={"API_KEY": None})

    def test_an_image_that_is_built_is_not_typed(self):
        self.refused("built", app="web", image=NEW)
        self.assertEqual(self.change("web", replicas=2)[0], 200)

    def test_an_app_with_a_volume_keeps_one_instance(self):
        self.contract("api", image=OLD, pvcMounts=[{"name": "data", "claimName": "api-data", "mountPath": "/data"}])
        self.refused("volume", replicas=2)
        self.assertEqual(self.change(image=NEW)[0], 200)

    def test_an_address_belongs_to_one_app(self):
        self.contract("other", image=OLD, ingress={"host": "taken.example.com"})
        self.refused("host-used", host="taken.example.com")
        for host in ("auth.dev.local", "dashboard.dev.local", "*.example.com", "https://example.com", "example.com/path"):
            with self.subTest(host=host):
                self.refused("invalid", host=host)

    def test_an_internal_app_stays_internal(self):
        self.contract("api", image=OLD)
        self.refused("internal", host="shop.example.com")

    def test_wrong_input(self):
        for changes in ({}, {"port": 1}, {"image": NEW, "namespace": "project-other"}, {"image": ""}, {"image": "a b"}, {"image": 3},
                        {"replicas": 0}, {"replicas": 11}, {"replicas": True}, {"replicas": "2"}, {"host": ""}, {"host": None},
                        {"variables": []}, {"variables": {"1A": "x"}}, {"variables": {"A": 1}}, {"variables": {"A": "x\0"}}):
            with self.subTest(changes=changes):
                before = self.doc()
                self.assertEqual(self.change(**changes)[0], 400)
                self.assertEqual(self.doc(), before)

    def test_only_those_who_deploy(self):
        for role in ("viewer", "auditor"):
            self.assertEqual(self.change(role=role, replicas=2)[0], 403)
        self.assertEqual(self.doc()["replicas"], 1)
        self.assertEqual(self.change("unknown", replicas=2)[0], 404)

    def test_the_audit_names_the_action_without_the_values(self):
        self.change(variables={"MODE": "private-value"})
        entries = self.call("GET", "/v1/audit", role="auditor")[1]["entries"]
        self.assertEqual([(e["action"], e["target"]) for e in entries], [("app.settings", "api")])
        self.assertNotIn("private-value", json.dumps(entries))

    def test_an_app_written_in_its_project(self):
        (self.examples / "acme.project.yaml").write_text(yaml.safe_dump({"name": "acme", "scope": "project", "apps": [
            {"name": "inside", "image": OLD, "port": 80, "healthPath": "/"}, {"name": "next", "image": OLD, "port": 80, "healthPath": "/"}]}))
        self.assertEqual(self.change("inside", image=NEW, replicas=2)[0], 200)
        apps = yaml.safe_load((self.examples / "acme.project.yaml").read_text())["apps"]
        self.assertEqual([(a["image"], a.get("replicas")) for a in apps], [(NEW, 2), (OLD, None)])


if __name__ == "__main__":
    unittest.main()
