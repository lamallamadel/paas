#!/usr/bin/env python3
"""An app says which services it needs, and is not deployed without them."""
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
sys.path[:0] = [str(ROOT / "control-plane/src"), str(ROOT / "infra/scripts/platform")]
os.environ.pop("DATABASE_URL", None)

import service_requirements as needs  # noqa: E402
from paas_control_plane import (  # noqa: E402
    app_connections, app_operations, project_operations, project_services, project_topology,
)
from paas_control_plane.rollout import Rollout  # noqa: E402

APP = {"name": "api", "image": "acme/api:1", "port": 80, "healthPath": "/", "service": {"port": 80}, "replicas": 1}
DB = {"service": "postgres", "variables": {"DB_HOST": "host", "DB_PASSWORD": "password"}}
KEYS = {
    ("ConfigMap", "acme-postgres-config"): {"POSTGRES_HOST", "POSTGRES_PORT"},
    ("Secret", "acme-db-credentials"): {"POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD", "DATABASE_URL"},
}


def full(**extra):
    return {**APP, "namespace": "project-acme", "scope": "project", **extra}


def container(app):
    script = ROOT / "infra/scripts/platform/render-app-deployment.py"
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "api.app.yaml"
        path.write_text(yaml.safe_dump(app))
        out = subprocess.run([sys.executable, str(script), str(path)], check=True, capture_output=True, text=True).stdout
    return yaml.safe_load(out)["spec"]["template"]["spec"]["containers"][0]


def validate(kind, doc):
    script = ROOT / f"infra/scripts/platform/validate-{kind}-contract.py"
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / f"x.{kind}.yaml"
        path.write_text(yaml.safe_dump(doc))
        return subprocess.run([sys.executable, str(script), str(path)], capture_output=True, text=True).stdout


class Contract(unittest.TestCase):
    def test_a_need_is_accepted_in_both_contracts(self):
        self.assertIn("VALID:", validate("app", full(requires=[DB])).split("IN")[0])
        self.assertTrue(validate("project", {"name": "acme", "apps": [{**APP, "requires": [DB]}]}).startswith("VALID"))

    def test_mistakes_are_refused(self):
        cases = {
            "unknown value": [{"service": "postgres", "variables": {"A": "hostname"}}],
            "unknown service": [{"service": "mysql"}],
            "bad name": [{"service": "postgres", "variables": {"A-B": "host"}}],
            "twice": [DB, {"service": "postgres"}],
            "same variable": [DB, {"service": "redis", "variables": {"DB_HOST": "host"}}],
        }
        for name, requires in cases.items():
            self.assertTrue(validate("app", full(requires=requires)).startswith("INVALID"), name)
            project = {"name": "acme", "apps": [{**APP, "requires": requires}]}
            self.assertTrue(validate("project", project).startswith("INVALID"), name)
        # Which of the two would win?
        both = full(requires=[DB], env=[{"name": "DB_HOST", "value": "elsewhere"}])
        self.assertIn("DB_HOST", validate("app", both))

    def test_each_value_is_one_that_the_service_provides(self):
        for service, meta in project_services.SERVICE_CATEGORIES.items():
            self.assertEqual({key for _, key in needs.VALUES[service].values()}, set(meta["connectionVars"]), service)


class Rendering(unittest.TestCase):
    def test_the_app_receives_the_names_that_it_asks_for(self):
        rendered = container(full(requires=[DB], env=[{"name": "MODE", "value": "x"}]))
        self.assertEqual({e["name"]: e.get("valueFrom") or e["value"] for e in rendered["env"]}, {
            "DB_HOST": {"configMapKeyRef": {"name": "acme-postgres-config", "key": "POSTGRES_HOST"}},
            "DB_PASSWORD": {"secretKeyRef": {"name": "acme-db-credentials", "key": "POSTGRES_PASSWORD"}},
            "MODE": "x",
        })
        self.assertNotIn("envFrom", rendered)

    def test_without_names_it_receives_the_usual_ones(self):
        rendered = container(full(requires=[{"service": "postgres"}]))
        self.assertEqual({e["name"] for e in rendered["env"]},
                         set(project_services.SERVICE_CATEGORIES["postgres"]["connectionVars"]))

    def test_the_variables_of_the_app_do_not_erase_the_login(self):
        app = full(attachedServices=[{"service": "keycloak"}],
                   env=[{"name": "MODE", "value": "x"}, {"name": "KEYCLOAK_REALM", "value": "mine"}])
        env = {e["name"]: e["value"] for e in container(app)["env"]}
        self.assertEqual((env["MODE"], env["KEYCLOAK_REALM"], env["KEYCLOAK_CLIENT_ID"]), ("x", "mine", "api"))

    def test_a_value_written_by_hand_stays_in_the_app(self):
        app = full(requires=[{"service": "postgres", "variables": {"PGSSLMODE": "custom"}}],
                   env=[{"name": "PGSSLMODE", "value": "disable"}])
        self.assertTrue(validate("app", app).startswith("VALID"))
        self.assertEqual(container(app)["env"], [{"name": "PGSSLMODE", "value": "disable"}])


class Problems(unittest.TestCase):
    def check(self, app, services, keys=KEYS):
        return needs.problems(app, services, lambda kind, name: keys.get((kind, name)))

    def test_what_is_missing(self):
        on = {"postgres": {"mode": "dedicated"}}
        self.assertEqual(self.check(full(requires=[DB]), on), [])
        self.assertEqual(self.check(full(requires=[DB]), {}), [{"service": "postgres", "reason": "service"}])
        self.assertEqual(self.check(full(requires=[DB]), {"postgres": {"mode": "none"}}),
                         [{"service": "postgres", "reason": "service"}])
        partial = {**KEYS, ("Secret", "acme-db-credentials"): {"POSTGRES_USER"}}
        self.assertEqual(self.check(full(requires=[DB]), on, partial), [
            {"service": "postgres", "reason": "value", "variable": "DB_PASSWORD",
             "source": "Secret acme-db-credentials", "key": "POSTGRES_PASSWORD"}])
        custom = [{"service": "postgres", "variables": {"PGSSLMODE": "custom"}}]
        self.assertEqual(self.check(full(requires=custom), on),
                         [{"service": "postgres", "reason": "custom", "variable": "PGSSLMODE"}])

    def test_an_attached_service_is_a_need_too(self):
        app = full(attachedServices=[{"service": "s3"}])
        found = self.check(app, {"s3": {"mode": "shared"}},
                           {("ConfigMap", "acme-s3-config"): {"S3_ENDPOINT", "S3_REGION", "S3_BUCKET"}})
        self.assertEqual({p["variable"] for p in found}, {"S3_ACCESS_KEY", "S3_SECRET_KEY"})

    def test_an_app_without_needs_never_asks_the_cluster(self):
        self.assertEqual(needs.problems(full(), {}, mock.Mock(side_effect=AssertionError)), [])

    def test_the_message_names_what_to_do(self):
        text = needs.problem_text("api", {"service": "postgres", "reason": "service"})
        self.assertIn("api", text)
        self.assertIn("postgres", text)


class Detection(unittest.TestCase):
    def test_the_names_of_the_variables(self):
        app = full(env=[{"name": "PGHOST", "value": ""}, {"name": "REDIS_URL", "value": "redis://other:6379"}],
                   configMapData={"DB_PASSWORD": "", "MODE": "x"})
        found = needs.hints(app)
        self.assertEqual({h["variable"]: h["provided"] for h in found["postgres"]}, {"PGHOST": False, "DB_PASSWORD": False})
        self.assertEqual([h["provided"] for h in found["redis"]], [True])
        self.assertEqual(set(found), {"postgres", "redis"})

    def test_which_value_a_name_expects(self):
        cases = {
            "postgres": {"DATABASE_URL": "url", "PGHOST": "host", "DB_NAME": "database", "PGDATABASE": "database",
                         "DB_USERNAME": "user", "POSTGRES_PASSWORD": "password", "DB_PORT": "port",
                         "SPRING_DATASOURCE_URL": "custom", "SPRING_DATASOURCE_USERNAME": "user", "PGSSLMODE": "custom"},
            "s3": {"AWS_ACCESS_KEY_ID": "accessKey", "AWS_SECRET_ACCESS_KEY": "secretKey", "S3_BUCKET": "bucket"},
            "keycloak": {"KEYCLOAK_ISSUER": "issuer", "OIDC_CLIENT_SECRET": "clientSecret", "KEYCLOAK_CLIENT_ID": "clientId"},
        }
        for service, names in cases.items():
            self.assertEqual({name: needs.expected_value(service, name) for name in names}, names, service)

    def test_the_errors_in_the_logs(self):
        lines = ["listening on 5432 items", "Error: connect ECONNREFUSED 127.0.0.1:5432",
                 'connection to server at "db", port 5432 failed: timeout expired', "dial tcp: 10.0.0.1:6379: i/o timeout"]
        self.assertEqual(needs.log_services(lines), ["postgres", "redis"])
        self.assertEqual(needs.log_services(["GET /5432 200", "connected to db:5432"]), [])


class InProject(unittest.TestCase):
    """Both kinds of apps: with a contract of their own, and written in the one of the project."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.folder = self.root / "infra/platform-contract/examples"
        self.folder.mkdir(parents=True)
        (self.root / "infra/scripts").symlink_to(ROOT / "infra/scripts")
        for name in ("app", "project"):
            (self.folder.parent / f"{name}-contract.schema.json").symlink_to(
                ROOT / f"infra/platform-contract/{name}-contract.schema.json")
        self.write({"postgres": {"mode": "dedicated"}})
        self.live = {key: set(value) for key, value in KEYS.items()}
        self.calls = []

        def kubectl(_root, args, **_options):
            self.calls.append(args)
            if args[:2] == ["create", "--dry-run=server"]:  # Secrets cannot be read.
                name = json.loads(_options["stdin"])["metadata"]["name"]
                return (1, "", "Error (AlreadyExists)") if ("Secret", name) in self.live else (0, "created", "")
            if "get" in args:
                keys = self.live.get(("ConfigMap", args[args.index("configmap") + 1]))
                return (0, " ".join(sorted(keys)), "") if keys is not None else (1, "", "Error (NotFound)")
            if args[0] == "kustomize":
                return 0, "", ""
            return 0, "", ""

        for module in (app_operations, project_operations, app_connections):
            for patch in (mock.patch.object(module, "run_kubectl", kubectl),):
                patch.start()
                self.addCleanup(patch.stop)
        for module in (app_operations, project_operations):
            for name, value in (("_create_pull_secret", lambda *_: (0, "", "")), ("wait_for_rollout", lambda *_: Rollout())):
                patch = mock.patch.object(module, name, value)
                patch.start()
                self.addCleanup(patch.stop)
        patch = mock.patch.object(project_operations, "_create_service_secrets", lambda *_: (0, "", ""))
        patch.start()
        self.addCleanup(patch.stop)

    def write(self, services, **extra):
        (self.folder / "web.app.yaml").write_text(yaml.safe_dump(full(name="web")))
        (self.folder / "acme.project.yaml").write_text(yaml.safe_dump({
            "name": "acme", "services": services,
            "apps": [{**APP, **extra}, {"ref": "infra/platform-contract/examples/web.app.yaml"}]}))

    def saved(self, name):
        if name == "web":
            return yaml.safe_load((self.folder / "web.app.yaml").read_text())
        return yaml.safe_load((self.folder / "acme.project.yaml").read_text())["apps"][0]

    def attach(self, app, service="postgres", **options):
        return project_services.attach_service_json(self.root, "acme", service, app, **options)

    def applied(self):
        return any(args[0] == "apply" for args in self.calls)

    def test_connect_then_detach(self):
        for app in ("api", "web"):
            result = self.attach(app, variables={"DB_HOST": "host", "PGSSLMODE": "custom"}, values={"PGSSLMODE": "disable"})
            self.assertTrue(result["success"], result)
            self.assertEqual(self.saved(app)["requires"],
                             [{"service": "postgres", "variables": {"DB_HOST": "host", "PGSSLMODE": "custom"}}])
            self.assertEqual(self.saved(app)["env"], [{"name": "PGSSLMODE", "value": "disable"}])
            self.assertNotIn("partOf", self.saved(app))
        info = project_services.service_info_json(self.root, "acme", "postgres")
        self.assertEqual((sorted(info["allApps"]), sorted(info["attachedApps"])), (["api", "web"], ["api", "web"]))
        self.assertFalse(project_services.remove_service_json(self.root, "acme", "postgres")["success"])
        with mock.patch.object(project_topology, "_kubectl_pods_by_app", lambda *_: {}):
            edges = project_topology.project_topology_json(self.root, "acme")["edges"]
        self.assertEqual(sorted(e["from"] for e in edges if e["to"] == "postgres"), ["api", "web"])
        for app in ("api", "web"):
            self.assertTrue(project_services.detach_service_json(self.root, "acme", "postgres", app)["success"])
            self.assertNotIn("requires", self.saved(app))

    def test_connecting_again_changes_the_names(self):
        self.attach("api", variables={"DB_HOST": "host"})
        self.assertTrue(self.attach("api", variables={"PGHOST": "host"})["success"])
        self.assertEqual(self.saved("api")["requires"], [{"service": "postgres", "variables": {"PGHOST": "host"}}])

    def test_the_service_replaces_the_value_written_before(self):
        self.write({"postgres": {"mode": "dedicated"}}, env=[{"name": "DB_HOST", "value": ""}, {"name": "MODE", "value": "x"}])
        self.assertTrue(self.attach("api", variables={"DB_HOST": "host"})["success"])
        self.assertEqual(self.saved("api")["env"], [{"name": "MODE", "value": "x"}])

    def test_a_mistake_changes_nothing(self):
        before = (self.folder / "acme.project.yaml").read_text()
        for variables, values in (({"DB_HOST": "nothing"}, {}), ({"A B": "host"}, {}), ({"PGSSLMODE": "custom"}, {})):
            self.assertFalse(self.attach("api", variables=variables, values=values)["success"], variables)
        self.assertEqual((self.folder / "acme.project.yaml").read_text(), before)

    def test_the_old_call_still_works(self):
        self.assertTrue(self.attach("api")["success"])
        self.assertEqual(self.saved("api")["attachedServices"], [{"service": "postgres"}])
        self.assertFalse(self.attach("api")["success"])

    def test_an_app_is_not_deployed_without_its_service(self):
        self.write({}, requires=[DB])
        result = app_operations.deploy_app_json(self.root, "api")
        self.assertFalse(result["success"])
        self.assertEqual(result["requirements"], [{"app": "api", "service": "postgres", "reason": "service"}])
        self.assertIn("postgres", result["error"])
        self.assertFalse(self.applied())

    def test_an_app_is_deployed_with_its_service(self):
        self.write({"postgres": {"mode": "dedicated"}}, requires=[DB])
        result = app_operations.deploy_app_json(self.root, "api")
        self.assertTrue(result["success"], result)
        self.assertTrue(self.applied())

    def test_an_app_waits_for_the_password(self):
        self.write({"postgres": {"mode": "dedicated"}}, requires=[DB])
        self.live = {}
        result = app_operations.deploy_app_json(self.root, "api")
        self.assertEqual({p["reason"] for p in result["requirements"]}, {"value"})
        self.assertFalse(self.applied())

    def test_a_project_is_not_deployed_without_a_service_that_an_app_needs(self):
        self.write({}, requires=[DB])
        result = project_operations.deploy_project_json(self.root, "acme")
        self.assertEqual([p["app"] for p in result["requirements"]], ["api"])
        self.assertFalse(self.applied())

    def test_a_guess_is_only_a_warning(self):
        self.write({"postgres": {"mode": "dedicated"}}, env=[{"name": "DB_HOST", "value": ""}])
        result = app_operations.deploy_app_json(self.root, "api")
        self.assertTrue(result["success"], result)
        self.assertEqual(len(result["warnings"]), 1)
        self.assertIn("DB_HOST", result["warnings"][0])

    def test_the_page_of_the_app(self):
        self.write({"postgres": {"mode": "dedicated"}}, requires=[DB], env=[{"name": "REDIS_URL", "value": ""}])
        with mock.patch.object(app_connections, "app_logs_json", lambda *_a, **_k: {"lines": ["ECONNREFUSED 10.0.0.1:4222"]}):
            payload = app_connections.app_connections_json(self.root, "api")
        self.assertEqual(payload["project"], "acme")
        services = {item["service"]: item for item in payload["services"]}
        self.assertEqual({k: (v["available"], v["connected"], v["suggested"]) for k, v in services.items()}, {
            "postgres": (True, True, False), "redis": (False, False, True), "nats": (False, False, True),
            "s3": (False, False, False), "keycloak": (False, False, False)})
        self.assertEqual(services["postgres"]["variables"][1], {
            "name": "DB_PASSWORD", "value": "password", "source": "Secret acme-db-credentials", "key": "POSTGRES_PASSWORD"})
        self.assertEqual(services["redis"]["proposal"], [{"name": "REDIS_URL", "value": "url"}])
        self.assertEqual(services["nats"]["inLogs"], True)
        self.assertEqual({v["name"] for v in services["nats"]["proposal"]}, {"NATS_URL", "NATS_HOST", "NATS_PORT"})

    def test_the_page_still_opens_without_the_cluster(self):
        self.write({"postgres": {"mode": "dedicated"}}, requires=[DB])
        with mock.patch.object(app_connections, "run_kubectl", lambda *_a, **_k: (1, "", "connection refused")), \
                mock.patch.object(app_connections, "app_logs_json", mock.Mock(side_effect=RuntimeError)):
            payload = app_connections.app_connections_json(self.root, "api")
        self.assertFalse(payload["verified"])
        self.assertEqual(payload["services"][0]["problems"], [])

    def test_the_command_line_refuses_too(self):
        self.write({}, requires=[DB])
        errors = io.StringIO()
        with contextlib.redirect_stderr(errors):
            code = needs.main([str(self.folder / "acme.project.yaml")], root=self.root, keys=lambda *_: None)
        self.assertEqual(code, 1)
        self.assertIn("postgres", errors.getvalue())


if __name__ == "__main__":
    unittest.main()
