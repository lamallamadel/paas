#!/usr/bin/env python3
"""A dedicated service must start, be reachable by its project, and by nobody else."""
import contextlib
import io
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "control-plane/src"), str(ROOT / "infra/scripts/platform"), str(ROOT / "infra/scripts/paas")]
os.environ.pop("DATABASE_URL", None)

import paas_json  # noqa: E402
import service_secrets  # noqa: E402
from paas_control_plane import project_create, project_operations, project_services  # noqa: E402

PORTS = {"postgres": 5432, "redis": 6379, "nats": 4222}


def contract(mode="dedicated", services=PORTS):
    return {"name": "acme", "services": {name: {"mode": mode} for name in services}}


def render(doc):
    script = ROOT / "infra/scripts/platform/render-project-bundle.py"
    with tempfile.TemporaryDirectory() as tmp:
        path, out = Path(tmp) / "acme.project.yaml", Path(tmp) / "out"
        path.write_text(yaml.safe_dump(doc))
        subprocess.run([sys.executable, str(script), str(path), str(out)], check=True, capture_output=True)
        names = yaml.safe_load((out / "kustomization.yaml").read_text())["resources"]
        return {(d["kind"], d["metadata"]["name"]): d for d in (yaml.safe_load((out / n).read_text()) for n in names)}


class Rendering(unittest.TestCase):
    def test_project_can_reach_its_services_only(self):
        docs = render(contract())
        for name, port in PORTS.items():
            pods = {"matchLabels": docs["StatefulSet", f"acme-{name}"]["spec"]["selector"]["matchLabels"]}
            ports = [{"protocol": "TCP", "port": port}]
            ingress = docs["NetworkPolicy", f"allow-{name}-ingress"]["spec"]
            self.assertEqual(ingress, {"podSelector": pods, "policyTypes": ["Ingress"],
                                       "ingress": [{"from": [{"podSelector": {}}], "ports": ports}]})
            egress = docs["NetworkPolicy", f"allow-{name}-egress"]["spec"]
            self.assertEqual(egress, {"podSelector": {}, "policyTypes": ["Egress"],
                                      "egress": [{"to": [{"podSelector": pods}], "ports": ports}]})

    def test_attached_app_receives_the_settings_of_its_project(self):
        # The dashboard writes contracts without partOf, and also deploys an app on its own.
        script = ROOT / "infra/scripts/platform/render-app-deployment.py"
        app = {"name": "api", "namespace": "project-acme", "image": "acme/api:1", "port": 80, "healthPath": "/",
               "attachedServices": [{"service": name} for name in PORTS]}
        for extra in ({}, {"partOf": "acme"}):
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "api.app.yaml"
                path.write_text(yaml.safe_dump({**app, **extra}))
                out = subprocess.run([sys.executable, str(script), str(path)], check=True, capture_output=True, text=True).stdout
            sources = yaml.safe_load(out)["spec"]["template"]["spec"]["containers"][0]["envFrom"]
            names = {next(v["name"] for k, v in source.items() if k.endswith("Ref")) for source in sources}
            self.assertLessEqual({"acme-db-credentials", "acme-postgres-config", "acme-redis-config", "acme-nats-config"}, names, extra)

    def test_an_app_does_not_limit_its_whole_project(self):
        # A quota applies to the namespace, which all the apps of a project share.
        script = ROOT / "infra/scripts/platform/render-app-bundle.py"
        app = {"name": "api", "namespace": "project-acme", "image": "acme/api:1", "port": 80, "healthPath": "/"}
        chosen = {"resourceQuota": {"limits.cpu": "3"}, "limitRange": {"default": {"cpu": "1"}}}
        for extra, files in (({}, set()), (chosen, {"resourcequota.yaml", "limitrange.yaml"})):
            with tempfile.TemporaryDirectory() as tmp:
                path, out = Path(tmp) / "api.app.yaml", Path(tmp) / "out"
                path.write_text(yaml.safe_dump({**app, **extra}))
                subprocess.run([sys.executable, str(script), str(path), str(out)], check=True, capture_output=True)
                listed = set(yaml.safe_load((out / "kustomization.yaml").read_text())["resources"])
                self.assertEqual({"resourcequota.yaml", "limitrange.yaml"} & listed, files)
                self.assertTrue(all((out / name).exists() for name in listed))

    def test_a_new_project_has_room_to_update_its_apps(self):
        with tempfile.TemporaryDirectory() as tmp:
            project_create.create_project_json(Path(tmp), "acme")
            created = yaml.safe_load(next(Path(tmp).rglob("acme.project.yaml")).read_text())
        for quota in (created["quotas"], render(contract())["ResourceQuota", "acme-quota"]["spec"]["hard"]):
            # Three databases and three apps, one of which runs twice during its update.
            self.assertGreaterEqual(float(quota["limits.cpu"]), 7 * 0.5)
            self.assertGreaterEqual(int(quota["limits.memory"].removesuffix("Gi")), 7 * 0.5)

    def test_projects_cannot_use_the_databases_of_the_platform(self):
        # They hold the data of Keycloak and of the control plane, under one account.
        validator = ROOT / "infra/scripts/platform/validate-project-contract.py"
        for name in PORTS:
            for mode, accepted in (("shared", False), ("dedicated", True)):
                with tempfile.TemporaryDirectory() as tmp:
                    path = Path(tmp) / "acme.project.yaml"
                    path.write_text(yaml.safe_dump({"scope": "project", "apps": [], **contract(mode, [name])}))
                    result = subprocess.run([sys.executable, str(validator), str(path)], capture_output=True, text=True)
                self.assertEqual(result.returncode == 0, accepted, (name, mode, result.stdout + result.stderr))

    def test_each_service_has_one_mode(self):
        for name in project_services.SERVICE_CATEGORIES:
            hosted = name in ("keycloak", "s3")
            for mode, accepted in (("shared", hosted), ("dedicated", not hosted)):
                with tempfile.TemporaryDirectory() as tmp:
                    path = Path(tmp) / "acme.project.yaml"
                    settings = {"PAAS_S3_ENDPOINT": "https://s3.example.com", "PAAS_S3_REGION": "gra"}
                    with mock.patch.object(project_services, "find_project_contract", lambda *_: path), \
                            mock.patch.object(project_services, "upsert_contract_file"), \
                            mock.patch.dict(os.environ, settings):
                        path.write_text("name: acme\n")
                        from_api = project_services.add_service_json(ROOT, "acme", name, mode)["success"]
                        path.write_text("name: acme\n")
                        with contextlib.redirect_stdout(io.StringIO()):
                            from_cli = paas_json.command_service_add(str(path), name, mode, [], None) == 0
                self.assertEqual((from_api, from_cli), (accepted, accepted), (name, mode))

    def test_apps_receive_the_address(self):
        docs = render(contract())
        data = {name: docs["ConfigMap", f"acme-{name}-config"]["data"] for name in PORTS}
        self.assertEqual(data["postgres"], {"POSTGRES_HOST": "acme-postgres", "POSTGRES_PORT": "5432"})
        self.assertEqual(data["redis"], {"REDIS_HOST": "acme-redis", "REDIS_PORT": "6379", "REDIS_URL": "redis://acme-redis:6379"})
        self.assertEqual(data["nats"], {"NATS_HOST": "acme-nats", "NATS_PORT": "4222", "NATS_URL": "nats://acme-nats:4222"})

    def test_documented_variables_are_provided(self):
        docs = render(contract())
        for name in PORTS:
            provided = set(docs["ConfigMap", f"acme-{name}-config"]["data"])
            if name == "postgres":
                provided |= set(service_secrets.postgres_values("acme"))
            self.assertEqual(set(project_services.SERVICE_CATEGORIES[name]["connectionVars"]), provided)

    def test_postgres_can_create_its_data_directory(self):
        # The volume root belongs to root: initdb needs a directory that it creates itself.
        container = render(contract())["StatefulSet", "acme-postgres"]["spec"]["template"]["spec"]["containers"][0]
        env = {e["name"]: e["value"] for e in container["env"]}
        self.assertTrue(env["PGDATA"].startswith(container["volumeMounts"][0]["mountPath"] + "/"))

    def test_only_kinds_that_kubernetes_knows(self):
        # Nothing installs the Prometheus operator: a ServiceMonitor makes the whole deployment fail.
        self.assertNotIn("ServiceMonitor", [kind for kind, _ in render(contract())])


class Secrets(unittest.TestCase):
    def run_main(self, doc, answers):
        calls = []

        def run(args, input=None, **_options):
            calls.append((args, input))
            code, error = answers.get(args[1], (0, ""))
            return subprocess.CompletedProcess(args, code, "", error)

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "acme.project.yaml"
            path.write_text(yaml.safe_dump(doc))
            with mock.patch.object(service_secrets.subprocess, "run", run):
                return service_secrets.main([str(path), tmp]), calls

    def test_password_is_created_before_the_apps(self):
        code, calls = self.run_main(contract(), {})
        self.assertEqual(code, 0)
        self.assertEqual([args[1] for args, _ in calls], ["apply", "create"])  # namespace, then secret
        secret = yaml.safe_load(calls[1][1])
        self.assertEqual((secret["metadata"]["namespace"], secret["metadata"]["name"]), ("project-acme", "acme-db-credentials"))
        values = secret["stringData"]
        self.assertGreaterEqual(len(values["POSTGRES_PASSWORD"]), 32)
        self.assertEqual(values["DATABASE_URL"], f"postgresql://app:{values['POSTGRES_PASSWORD']}@acme-postgres:5432/app")
        for args, _ in calls:  # other processes can read the arguments
            self.assertNotIn(values["POSTGRES_PASSWORD"], " ".join(args))

    def test_existing_password_is_kept(self):
        exists = 'Error from server (AlreadyExists): error when creating "STDIN": secrets "acme-db-credentials" already exists'
        self.assertEqual(self.run_main(contract(), {"create": (1, exists)})[0], 0)

    def test_other_errors_are_reported(self):
        self.assertNotEqual(self.run_main(contract(), {"create": (1, "Forbidden")})[0], 0)
        self.assertNotEqual(self.run_main(contract(), {"apply": (1, "Forbidden")})[0], 0)

    def test_nothing_to_do_without_dedicated_postgres(self):
        self.assertEqual(self.run_main(contract(services=["redis"]), {}), (0, []))
        self.assertEqual(self.run_main({"name": "acme"}, {}), (0, []))

    def test_deployment_stops_when_the_secret_is_missing(self):
        applied = []
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "acme.project.yaml"
            path.write_text(yaml.safe_dump(contract()))
            with mock.patch.object(project_operations, "find_project_contract", lambda *_: path), \
                    mock.patch.object(project_operations, "_render_dir", lambda *_: Path(tmp) / "out"), \
                    mock.patch.object(project_operations, "_create_service_secrets", lambda *_: (1, "", "Forbidden")), \
                    mock.patch.object(project_operations, "run_kubectl", lambda _r, args, **_o: applied.append(args[0]) or (0, "", "")):
                result = project_operations.deploy_project_json(ROOT, "acme")
        self.assertFalse(result["success"])
        self.assertIn("Forbidden", result["output"])
        self.assertNotIn("apply", applied)


if __name__ == "__main__":
    unittest.main()
