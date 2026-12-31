#!/usr/bin/env python3
"""Secrets typed in the dashboard: written in the cluster, never shown, never kept anywhere else."""
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_deploy_hooks import ROOT, HttpHooks  # noqa: E402

from paas_control_plane import app_operations, app_revisions, app_secrets  # noqa: E402
from paas_control_plane.contract_validation import validate_contract_yaml  # noqa: E402

VALUE = "s3cr3t-Ünïcode\nline 2"
STORE = "paas-app-secrets"


class Cluster:
    """Only the store of the apps: like the real account, it cannot do anything else on secrets."""

    def __init__(self, namespaces=("project-acme",)):
        self.namespaces, self.stores, self.calls, self.down = set(namespaces), {}, [], False

    def __call__(self, _root, args, *, timeout=30, stdin=None):
        self.calls.append(args)
        namespace = args[args.index("-n") + 1]
        if self.down:
            return 1, "", f"error near {stdin}"
        if "create" in args:
            document = json.loads(stdin)
            assert document["metadata"]["name"] == STORE
            if namespace not in self.namespaces:
                return 1, "", f'namespaces "{namespace}" not found (NotFound)'
            if namespace in self.stores:
                return 1, "", "Error from server (AlreadyExists): secrets already exists"
            self.stores[namespace] = {}
            return 0, "", ""
        assert args[args.index("secret") + 1] == STORE
        if namespace not in self.stores:
            return 1, "", "Error from server (NotFound): not found"
        if "patch" in args:
            for key, value in json.loads(stdin)["data"].items():
                self.stores[namespace].pop(key, None) if value is None else self.stores[namespace].update({key: value})
            return 0, "", ""
        return 0, " ".join(self.stores[namespace]), ""


class Secrets(HttpHooks):
    def setUp(self):
        super().setUp()
        self.cluster = Cluster()
        for target in (mock.patch.object(app_secrets, "run_kubectl", self.cluster),
                       mock.patch.object(app_secrets, "contract_error", lambda _root, doc: self.validate(doc))):
            target.start()
            self.addCleanup(target.stop)

    def validate(self, doc):
        result = validate_contract_yaml(yaml.safe_dump(doc), "app", ROOT)
        return None if result.valid else result.errors[0]

    def put(self, variable="API_KEY", value=VALUE, app="api", role="operator"):
        return self.call("POST", f"/v1/apps/{app}/secrets", {"variable": variable, "value": value}, role=role)

    def remove(self, variable="API_KEY", app="api", role="operator"):
        return self.call("POST", f"/v1/apps/{app}/secrets/delete", {"variable": variable}, role=role)

    def env(self, app="api"):
        return {item["name"]: item for item in
                yaml.safe_load((self.examples / f"{app}.app.yaml").read_text()).get("env", [])}

    def key(self, variable="API_KEY"):
        return self.env()[variable]["valueFrom"]["secretKeyRef"]["key"]

    def test_the_value_goes_to_the_cluster_and_nowhere_else(self):
        import base64
        status, body = self.put()
        self.assertEqual(status, 200, body)
        reference = self.env()["API_KEY"]["valueFrom"]["secretKeyRef"]
        self.assertEqual(reference["name"], STORE)
        self.assertTrue(reference["key"].startswith("api.API_KEY."))
        self.assertEqual(base64.b64decode(self.cluster.stores["project-acme"][reference["key"]]).decode(), VALUE)
        everything = json.dumps(body) + json.dumps(self.cluster.calls) + "".join(
            path.read_text() for path in self.root.rglob("*") if path.is_file())
        for text in ("s3cr3t", base64.b64encode(VALUE.encode()).decode()):
            self.assertNotIn(text, everything)

    def test_a_new_value_has_a_new_key_so_that_a_deployment_replaces_the_pods(self):
        self.put()
        first = self.key()
        self.put(value="other")
        self.assertNotEqual(self.key(), first)
        # The running version, and a rollback, still find theirs.
        self.assertIn(first, self.cluster.stores["project-acme"])
        self.assertEqual(len(self.env()), 1)

    def test_it_replaces_a_plain_value(self):
        self.contract("api", image="nginx:1", env=[{"name": "API_KEY", "value": "visible"}, {"name": "A", "value": "b"}])
        self.put()
        self.assertNotIn("value", self.env()["API_KEY"])
        self.assertEqual(self.env()["A"], {"name": "A", "value": "b"})

    def test_remove(self):
        self.put()
        self.assertEqual(self.remove()[0], 200)
        self.assertEqual(self.env(), {})
        self.assertEqual(self.remove()[0], 404)

    def test_a_plain_variable_is_not_removed_as_a_secret(self):
        self.contract("api", image="nginx:1", env=[{"name": "MODE", "value": "x"}])
        self.assertEqual(self.remove("MODE")[0], 404)
        self.assertIn("MODE", self.env())

    def test_only_those_who_deploy(self):
        for role in ("viewer", "auditor"):
            self.assertEqual(self.put(role=role)[0], 403)
            self.assertEqual(self.remove(role=role)[0], 403)
        self.assertEqual(self.cluster.calls, [])

    def test_the_audit_names_the_action_without_the_value(self):
        self.put()
        self.remove()
        entries = self.call("GET", "/v1/audit", role="auditor")[1]["entries"]
        self.assertEqual([(e["action"], e["target"]) for e in entries],
                         [("app.secret.remove", "api"), ("app.secret.set", "api")])
        self.assertNotIn("s3cr3t", json.dumps(entries))

    def test_wrong_input_changes_nothing(self):
        before = (self.examples / "api.app.yaml").read_text()
        for variable, value in (("1KEY", "x"), ("A-B", "x"), ("", "x"), (None, "x"), ("K", ""), ("K", None),
                                ("K", 3), ("K", "a\0b"), ("K", "x" * 70000), ("K" * 200, "x")):
            self.assertEqual(self.put(variable, value)[0], 400, (variable, str(value)[:9]))
        self.assertEqual(self.put(app="absent")[0], 404)
        self.assertEqual((self.examples / "api.app.yaml").read_text(), before)
        self.assertEqual(self.cluster.calls, [])

    def test_a_variable_given_by_a_service_is_refused_before_writing(self):
        self.contract("api", image="nginx:1", requires=[{"service": "postgres", "variables": {"DB_PASSWORD": "password"}}])
        status, body = self.put("DB_PASSWORD")
        self.assertEqual(status, 400, body)
        self.assertEqual(self.cluster.calls, [])

    def test_a_cluster_failure_changes_nothing_and_does_not_leak(self):
        self.cluster.down = True
        status, body = self.put()
        self.assertEqual((status, self.env()), (502, {}))
        self.assertNotIn("czNjcjN0", json.dumps(body))

    def test_a_project_that_was_never_deployed(self):
        self.cluster.namespaces.clear()
        status, body = self.put()
        self.assertEqual((status, self.env()), (409, {}))
        self.assertIn("deploy", body["error"])

    def test_old_values_are_erased_when_no_version_uses_them(self):
        store = self.cluster.stores.setdefault("project-acme", {})
        old = {name: f"api.{name}.20200101000000000000" for name in ("API_KEY", "GONE")}
        store.update({key: "x" for key in old.values()})
        store.update({"api.API_KEY.20200102000000000000": "x", "web.API_KEY.20200101000000000000": "x"})
        reference = lambda key: {"valueFrom": {"secretKeyRef": {"name": STORE, "key": key}}}
        version = yaml.safe_dump({"env": [{"name": name, **reference(key)} for name, key in old.items()]})
        self.put()
        with mock.patch.object(app_revisions, "revision_contracts", return_value=[version]):
            app_secrets.forget_unused(self.root, "api")
        # API_KEY: the current one and the one of a kept version. GONE was removed on purpose.
        self.assertEqual(set(store), {self.key(), old["API_KEY"], "web.API_KEY.20200101000000000000"})

    def test_a_value_being_saved_is_not_erased(self):
        self.put()
        self.remove()
        app_secrets.forget_unused(self.root, "api")
        self.assertEqual(len(self.cluster.stores["project-acme"]), 1)

    def test_deleting_the_app_erases_its_values(self):
        self.put()
        self.cluster.stores["project-acme"]["web.K.20200101000000000000"] = "x"
        app_secrets.forget_app(self.root, "api", "project-acme")
        self.assertEqual(set(self.cluster.stores["project-acme"]), {"web.K.20200101000000000000"})

    def test_an_app_cannot_use_the_values_of_its_neighbours(self):
        app = {"name": "api", "namespace": "project-acme", "image": "nginx:1", "port": 80, "healthPath": "/"}
        reference = lambda key: {"env": [{"name": "K", "valueFrom": {"secretKeyRef": {"name": STORE, "key": key}}}]}
        self.assertIsNone(self.validate({**app, **reference("api.K.1")}))
        for extra in (reference("web.K.1"), {"secretName": STORE},
                      {"extraVolumes": [{"name": "s", "secret": {"secretName": STORE}}]}):
            self.assertIsNotNone(self.validate({**app, **extra}), extra)
            project = {"name": "acme", "apps": [{k: v for k, v in {**app, **extra}.items() if k != "namespace"}]}
            self.assertFalse(validate_contract_yaml(yaml.safe_dump(project), "project", ROOT).valid, extra)
        project = {"name": "acme", "apps": [{**{k: v for k, v in app.items() if k != "namespace"}, **reference("api.K.1")}]}
        result = validate_contract_yaml(yaml.safe_dump(project), "project", ROOT)
        self.assertTrue(result.valid, result.errors)


class Rights(unittest.TestCase):
    def test_the_accounts_only_reach_the_store_of_the_apps(self):
        folder = ROOT / "infra/k3s/projects/platform-dashboard"
        rules = yaml.safe_load((folder / "clusterrole-app-secrets.yaml").read_text())["rules"]
        for rule in rules:
            if rule["verbs"] != ["create"]:
                self.assertEqual(rule["resourceNames"], [STORE])
        subjects = yaml.safe_load((folder / "clusterrolebinding-app-secrets.yaml").read_text())["subjects"]
        self.assertEqual({s["name"] for s in subjects}, {"paas-control-plane", "paas-control-plane-worker"})
        self.assertIn("clusterrole-app-secrets.yaml", (folder / "kustomization.yaml").read_text())


del HttpHooks  # its own tests run in test_deploy_hooks.py

if __name__ == "__main__":
    unittest.main()
