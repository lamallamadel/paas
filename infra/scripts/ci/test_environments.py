#!/usr/bin/env python3
"""dev and staging stay separate: addresses, reserved hosts, secrets and cluster.

Offline: kubectl only builds manifests, or is replaced by a stub.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
ENVIRONMENTS = ROOT / "infra/environments"
OVERLAYS = ROOT / "infra/k3s/environments"
PLATFORM = ("platform-builds", "platform-dashboard", "platform-observability", "platform-shared")
sys.path.insert(0, str(ROOT / "control-plane/src"))


def settings(name):
    return yaml.safe_load((ENVIRONMENTS / f"{name}.yaml").read_text())


def build(project):
    result = subprocess.run(["kubectl", "kustomize", str(OVERLAYS / "staging" / project)],
                            capture_output=True, text=True)
    if result.returncode:
        raise AssertionError(result.stderr)
    return [doc for doc in yaml.safe_load_all(result.stdout) if doc]


def find(docs, kind, name):
    return next(d for d in docs if d["kind"] == kind and d["metadata"]["name"] == name)


def validate(host, domain=None):
    contract = yaml.safe_load((ROOT / "infra/platform-contract/examples/project-pilot.app.yaml").read_text())
    contract["ingress"]["host"] = host
    env = {k: v for k, v in os.environ.items() if k != "PAAS_DOMAIN"}
    if domain:
        env["PAAS_DOMAIN"] = domain
    with tempfile.NamedTemporaryFile("w", suffix=".app.yaml") as handle:
        yaml.safe_dump(contract, handle)
        handle.flush()
        return subprocess.run([sys.executable, str(ROOT / "infra/scripts/platform/validate-app-contract.py"),
                               handle.name], capture_output=True, text=True, env=env)


class StagingManifests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = settings("staging")
        cls.docs = {project: build(project) for project in PLATFORM}

    def test_nothing_from_dev_remains(self):
        for project, docs in self.docs.items():
            for doc in docs:
                if doc["metadata"]["name"].startswith("platform-dashboard-runtime-"):
                    continue  # source code and examples, never seeded outside dev
                with self.subTest(project=project, kind=doc["kind"], name=doc["metadata"]["name"]):
                    text = json.dumps(doc)
                    self.assertNotIn("dev.local", text)
                    self.assertNotIn("172.28.0.", text)
                    self.assertNotIn('"environment": "dev"', text)
                    self.assertNotIn('"APP_ENV": "dev"', text)

    def test_configmaps_fit_in_kubernetes(self):
        for docs in self.docs.values():
            for doc in docs:
                if doc["kind"] == "ConfigMap":
                    # The hard limit is 1 MiB: leave room to notice before a deployment fails.
                    self.assertLess(len(json.dumps(doc)), 800 * 1024, doc["metadata"]["name"])

    def test_addresses_come_from_the_environment(self):
        domain = self.env["domain"]
        dashboard, shared = self.docs["platform-dashboard"], self.docs["platform-shared"]
        self.assertEqual(find(dashboard, "Ingress", "paas-dashboard")["spec"]["rules"][0]["host"], f"dashboard.{domain}")
        self.assertEqual(find(shared, "Ingress", "auth")["spec"]["rules"][0]["host"], f"auth.{domain}")
        self.assertEqual(find(dashboard, "ConfigMap", "paas-dashboard-config")["data"]["NEXTAUTH_URL"],
                         f"https://dashboard.{domain}")
        keycloak = find(shared, "Deployment", "auth")["spec"]["template"]["spec"]["containers"][0]
        env = {e["name"]: e.get("value") for e in keycloak["env"]}
        self.assertEqual((env["KC_HOSTNAME"], env.get("KC_HOSTNAME_URL")), (f"https://auth.{domain}", None))
        job = find(shared, "Job", "provision-paas-realm")["spec"]["template"]["spec"]["containers"][0]
        env = {e["name"]: e.get("value") for e in job["env"]}
        self.assertEqual(env["PAAS_DASHBOARD_URL"], f"https://dashboard.{domain}")
        self.assertEqual(env["PAAS_LOCAL_DASHBOARD_URL"], env["PAAS_DASHBOARD_URL"])

    def test_services_know_their_domain(self):
        for name in ("paas-dashboard-config", "paas-control-plane-config"):
            data = find(self.docs["platform-dashboard"], "ConfigMap", name)["data"]
            self.assertEqual((data["PAAS_DOMAIN"], data["APP_ENV"]), (self.env["domain"], "staging"))
        self.assertEqual((data["PAAS_S3_ENDPOINT"], data["PAAS_S3_REGION"]), (self.env["s3Endpoint"], self.env["s3Region"]))

    def test_kubernetes_api_address(self):
        for project, name in (("platform-dashboard", "allow-egress-to-kube-api"),
                              ("platform-observability", None)):
            cidrs = [to["ipBlock"]["cidr"] for d in self.docs[project] if d["kind"] == "NetworkPolicy"
                     and name in (None, d["metadata"]["name"])
                     for rule in d["spec"].get("egress") or [] for to in rule.get("to") or []
                     if "ipBlock" in to and any(p.get("port") == 6443 for p in rule.get("ports") or [])]
            self.assertEqual(cidrs, [f"{self.env['kubeApiAddress']}/32"], project)


class DevCluster(unittest.TestCase):
    def test_control_plane_knows_the_object_storage(self):
        path = ROOT / "infra/k3s/projects/platform-dashboard/configmap-control-plane.yaml"
        data, env = yaml.safe_load(path.read_text())["data"], settings("dev")
        self.assertEqual((data["PAAS_S3_ENDPOINT"], data["PAAS_S3_REGION"]), (env["s3Endpoint"], env["s3Region"]))

    def test_policies_allow_the_local_cluster(self):
        import ipaddress
        subnet = yaml.safe_load((ROOT / "infra/scripts/dev/k3d.yaml").read_text())["subnet"]
        self.assertIn(ipaddress.ip_address(settings("dev")["kubeApiAddress"]), ipaddress.ip_network(subnet))
        for path in ("platform-dashboard/networkpolicy-allow-egress-to-kube-api.yaml",
                     "platform-observability/networkpolicy-allow-kube-api.yaml"):
            self.assertIn(f"cidr: {subnet}\n", (ROOT / "infra/k3s/projects" / path).read_text())

    def test_private_images_come_from_the_workstation(self):
        for project in ("platform-shared", "platform-dashboard"):
            text = subprocess.run(["kubectl", "kustomize", str(OVERLAYS / "dev" / project)],
                                  check=True, capture_output=True, text=True).stdout
            for doc in filter(None, yaml.safe_load_all(text)):
                if doc["kind"] != "Deployment":
                    continue
                spec = doc["spec"]["template"]["spec"]
                for container in spec["containers"] + (spec.get("initContainers") or []):
                    if container["image"].startswith("ghcr.io/lamallamadel/"):
                        self.assertEqual(container.get("imagePullPolicy", "IfNotPresent"), "IfNotPresent",
                                         f"{doc['metadata']['name']}/{container['name']}")


class ReservedHosts(unittest.TestCase):
    def test_platform_hosts_follow_the_domain(self):
        for host in ("auth.paas.vercite.ai", "login.dashboard.paas.vercite.ai", "paas.vercite.ai"):
            self.assertIn("reserved", (r := validate(host, "paas.vercite.ai")).stdout + r.stderr, host)
        self.assertEqual(validate("demo.paas.vercite.ai", "paas.vercite.ai").returncode, 0)

    def test_dev_is_the_default(self):
        self.assertNotEqual(validate("auth.dev.local").returncode, 0)
        self.assertEqual(validate("demo.dev.local").returncode, 0)


class ControlPlane(unittest.TestCase):
    def setUp(self):
        self.saved = dict(os.environ)
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(self.saved)))

    def test_new_apps_use_the_domain(self):
        from paas_control_plane.app_contract import build_app_contract_dict
        app = {"name": "demo", "namespace": "project-demo", "image": "nginx:1.27"}
        os.environ.pop("PAAS_DOMAIN", None)
        self.assertEqual(build_app_contract_dict(app)["ingress"]["host"], "demo.dev.local")
        os.environ["PAAS_DOMAIN"] = "paas.vercite.ai"
        self.assertEqual(build_app_contract_dict(app)["ingress"]["host"], "demo.paas.vercite.ai")

    def test_examples_are_only_seeded_in_dev(self):
        from unittest import mock
        from paas_control_plane import contract_registry
        os.environ["APP_ENV"] = "staging"
        with mock.patch.object(contract_registry, "_enabled", return_value=True), \
                mock.patch.object(contract_registry, "_pg_connect", side_effect=AssertionError("connected")):
            self.assertEqual(contract_registry.seed_example_contracts(ROOT)["seeded"], {"app": 0, "project": 0})


class LoginRedirects(unittest.TestCase):
    """Chrome applies form-action to the redirect that follows the login form."""

    @staticmethod
    def form_action(realm):
        policy = realm["browserSecurityHeaders"]["contentSecurityPolicy"]
        return next(d.split()[1:] for d in policy.split(";") if d.split()[:1] == ["form-action"])

    def test_platform_login_can_return_to_the_dashboard(self):
        path = ROOT / "infra/k3s/projects/platform-shared/auth/realm-paas-configmap.yaml"
        realm = json.loads(yaml.safe_load(path.read_text())["data"]["realm-paas.json"])
        self.assertEqual(self.form_action(realm), ["'self'", "__PAAS_LOCAL_DASHBOARD_URL__", "__PAAS_DASHBOARD_URL__"])

    def test_project_login_can_return_to_its_apps(self):
        client = {"clientId": "web", "clientType": "public", "redirectUris": [
            "https://demo.example.com/callback", "https://demo.example.com/other", "http://localhost:3000/*",
            "https://x.example.com; script-src */cb", "com.example.app:/callback"]}
        with tempfile.NamedTemporaryFile("w", suffix=".project.yaml") as handle:
            yaml.safe_dump({"name": "demo", "services": {"keycloak": {"clients": [client]}}}, handle)
            handle.flush()
            output = subprocess.run([sys.executable, str(ROOT / "infra/scripts/platform/render-realm-json.py"), handle.name],
                                    check=True, capture_output=True, text=True).stdout
        self.assertEqual(self.form_action(json.loads(output)),
                         ["'self'", "https://demo.example.com", "http://localhost:3000"])


class Secrets(unittest.TestCase):
    def test_staging_catalog_has_names_only(self):
        catalog = yaml.safe_load((ROOT / settings("staging")["secretsCatalog"]).read_text())
        dev = yaml.safe_load((ROOT / settings("dev")["secretsCatalog"]).read_text())
        for item in catalog["secrets"]:
            self.assertNotIn("values", item, item["secretName"])
        needed = {(i["namespace"], i["secretName"]) for i in dev["secrets"]
                  if i["namespace"].startswith("platform-") and "mappings" in i}
        # The dev cluster is thrown away: nothing is saved outside of it.
        needed |= {(namespace, "paas-backup-storage") for namespace in ("platform-shared", "platform-dashboard")}
        needed.add(("kube-system", "k3s-etcd-snapshot-s3-config"))
        needed.add(("platform-observability", "alertmanager-email"))
        needed.add(("platform-dashboard", "paas-files-pool"))
        self.assertEqual({(i["namespace"], i["secretName"]) for i in catalog["secrets"]}, needed)


class DeployScripts(unittest.TestCase):
    def run_script(self, *command, cluster="", env_name=None, secret="value"):
        with tempfile.TemporaryDirectory() as tmp:
            log, stub = Path(tmp, "log"), Path(tmp, "kubectl")
            log.touch()
            stub.write_text('#!/bin/sh\necho "$@" >> "$STUB_LOG"\n'
                            'case "$*" in *paas-environment*) printf %s "$STUB_CLUSTER";; esac\n')
            stub.chmod(0o755)
            Path(tmp, "infisical").write_text('#!/bin/sh\nprintf "\\ninfisical %s\\n" "$*" >> "$STUB_LOG"\necho "$STUB_SECRET"\n')
            Path(tmp, "infisical").chmod(0o755)
            config = Path(tmp, "cluster.yaml")
            config.touch()
            env = {**os.environ, "PATH": f"{tmp}:{os.environ['PATH']}", "KUBECONFIG": str(config), "HOME": tmp,
                   "STUB_LOG": str(log), "STUB_CLUSTER": cluster, "STUB_SECRET": secret}
            env.pop("PAAS_ENV", None)
            if env_name:
                env["PAAS_ENV"] = env_name
            result = subprocess.run(["bash", *command], cwd=ROOT, env=env, capture_output=True, text=True, timeout=30)
            return result.returncode, result.stdout + result.stderr, log.read_text()

    COMMANDS = (["infra/scripts/deploy/apply-project.sh", "platform-shared"],
                ["infra/scripts/deploy/apply-all-projects.sh"],
                ["infra/scripts/deploy/refresh-project.sh", "platform-shared"],
                ["infra/scripts/secrets/sync-all-from-catalog.sh"],
                ["infra/scripts/secrets/sync-infisical-secret.sh", "platform-shared", "example", "KEY=NAME"])

    def test_secrets_come_from_the_same_environment(self):
        # Without --env, Infisical answers with the values of dev.
        for command in self.COMMANDS[3:]:
            with self.subTest(command=command):
                code, output, calls = self.run_script(*command, cluster="staging", env_name="staging")
                self.assertEqual(code, 0, output)
                reads = [c for c in calls.splitlines() if c.startswith("infisical ")]
                self.assertTrue(reads)
                self.assertEqual([c for c in reads if "--env staging" not in c], [])

    def test_a_missing_secret_stops_the_sync(self):
        # Infisical says nothing and succeeds when a secret does not exist.
        for command in self.COMMANDS[3:]:
            with self.subTest(command=command):
                code, output, calls = self.run_script(*command, cluster="staging", env_name="staging", secret="")
                self.assertNotEqual(code, 0)
                self.assertIn("not found in Infisical", output)
                self.assertNotIn("create secret", calls)

    def test_environment_is_mandatory(self):
        for command in self.COMMANDS:
            with self.subTest(command=command):
                code, output, calls = self.run_script(*command, cluster="staging")
                self.assertNotEqual(code, 0)
                self.assertIn("PAAS_ENV", output)
                self.assertNotIn("apply", calls)

    def test_wrong_or_unmarked_cluster_is_refused(self):
        for command in self.COMMANDS:
            for cluster in ("dev", ""):
                with self.subTest(command=command, cluster=cluster):
                    code, output, calls = self.run_script(*command, cluster=cluster, env_name="staging")
                    self.assertNotEqual(code, 0)
                    self.assertIn("staging", output)
                    self.assertNotIn("apply", calls)

    def test_staging_uses_its_overlay(self):
        code, output, calls = self.run_script(*self.COMMANDS[0], cluster="staging", env_name="staging")
        self.assertEqual(code, 0, output)
        self.assertIn("apply -k infra/k3s/environments/staging/platform-shared", calls)

    def test_large_configmaps_can_be_applied(self):
        # Client-side apply copies each object in an annotation limited to 256 KiB.
        _, _, calls = self.run_script(*self.COMMANDS[0], cluster="staging", env_name="staging")
        self.assertRegex(calls, r"apply -k \S+ --server-side")

    def test_dev_only_projects_never_reach_staging(self):
        code, _, calls = self.run_script("infra/scripts/deploy/apply-project.sh", "project-pilot",
                                         cluster="staging", env_name="staging")
        self.assertNotEqual(code, 0)
        self.assertNotIn("apply", calls)


if __name__ == "__main__":
    unittest.main()
