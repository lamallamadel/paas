#!/usr/bin/env python3
"""In staging every address is served over HTTPS, and the certificate authority can check it."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "control-plane/src"))
from paas_control_plane import app_readonly  # noqa: E402

SOLVER = {"acme.cert-manager.io/http01-solver": "true"}
APP = """name: demo
namespace: project-demo
image: nginx:1.27
port: 8080
healthPath: /
ingress: {host: demo.paas.vercite.ai}
"""


def build(project):
    out = subprocess.run(["kubectl", "kustomize", str(ROOT / "infra/k3s/environments/staging" / project)],
                         check=True, capture_output=True, text=True).stdout
    return [doc for doc in yaml.safe_load_all(out) if doc]


def render(issuer):
    env = {**os.environ, "PAAS_DOMAIN": "paas.vercite.ai", "PAAS_TLS_ISSUER": issuer}
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp, "demo.app.yaml")
        path.write_text(APP)
        script = ROOT / "infra/scripts/platform/render-app-bundle.py"
        # What remains here is also what is removed with the app.
        subprocess.run([sys.executable, str(script), str(path), f"{tmp}/out", "--skip-namespace-resources"],
                       check=True, capture_output=True, env=env)
        out = subprocess.run(["kubectl", "kustomize", f"{tmp}/out"], check=True, capture_output=True, text=True).stdout
        return [doc for doc in yaml.safe_load_all(out) if doc]


class Tls(unittest.TestCase):
    def assert_served_over_https(self, docs, host):
        ingress, = [d for d in docs if d["kind"] == "Ingress"]
        self.assertEqual(ingress["metadata"]["annotations"]["cert-manager.io/cluster-issuer"], "letsencrypt")
        tls, = ingress["spec"]["tls"]
        self.assertEqual((tls["hosts"], ingress["spec"]["rules"][0]["host"]), ([host], host))
        self.assertTrue(tls["secretName"])
        policy, = [d for d in docs if d["kind"] == "NetworkPolicy" and d["spec"]["podSelector"].get("matchLabels") == SOLVER]
        rule, = policy["spec"]["ingress"]
        self.assertEqual(rule["ports"], [{"protocol": "TCP", "port": 8089}])
        self.assertEqual(rule["from"][0]["podSelector"]["matchLabels"], {"app.kubernetes.io/name": "traefik"})

    def test_platform(self):
        self.assert_served_over_https(build("platform-dashboard"), "dashboard.paas.vercite.ai")
        self.assert_served_over_https(build("platform-shared"), "auth.paas.vercite.ai")

    def test_apps(self):
        self.assert_served_over_https(render("letsencrypt"), "demo.paas.vercite.ai")

    def test_dev_stays_on_http(self):
        docs = render("")
        ingress, = [d for d in docs if d["kind"] == "Ingress"]
        self.assertNotIn("tls", ingress["spec"])
        self.assertFalse([d for d in docs if d["kind"] == "NetworkPolicy"])

    def test_everyone_uses_the_issuer_of_the_environment(self):
        staging, dev = (yaml.safe_load((ROOT / f"infra/environments/{name}.yaml").read_text()) for name in ("staging", "dev"))
        self.assertEqual((staging["tlsIssuer"], dev["tlsIssuer"]), ("letsencrypt", ""))
        config, = [d for d in build("platform-dashboard") if d["metadata"]["name"] == "paas-control-plane-config"]
        self.assertEqual(config["data"]["PAAS_TLS_ISSUER"], staging["tlsIssuer"])
        issuers = {d["metadata"]["name"]: d["spec"]["acme"]["server"] for d in build("platform-certificates")
                   if d["kind"] == "ClusterIssuer"}
        self.assertEqual(issuers, {"letsencrypt": "https://acme-v02.api.letsencrypt.org/directory",
                                   "letsencrypt-test": "https://acme-staging-v02.api.letsencrypt.org/directory"})

    def test_the_entry_survives_the_loss_of_a_server(self):
        docs = build("platform-certificates")
        traefik, = [yaml.safe_load(d["spec"]["valuesContent"]) for d in docs if d["kind"] == "HelmChartConfig"]
        self.assertEqual(traefik["deployment"]["replicas"], 2)
        spread, = traefik["topologySpreadConstraints"]
        self.assertEqual((spread["topologyKey"], spread["whenUnsatisfiable"], spread["labelSelector"]["matchLabels"]),
                         ("kubernetes.io/hostname", "DoNotSchedule", {"app.kubernetes.io/name": "traefik"}))
        self.assertEqual(traefik["podDisruptionBudget"], {"enabled": True, "minAvailable": 1})
        # K3s keeps the rest of its own DNS, and already spreads it: only the number is ours.
        dns, = [d for d in docs if d["kind"] == "Deployment"]
        self.assertEqual((dns["metadata"]["name"], dns["metadata"]["namespace"], dns["spec"]), ("coredns", "kube-system", {"replicas": 2}))

    def test_the_login_and_the_dashboard_survive_the_loss_of_a_server(self):
        everything = build("platform-shared") + build("platform-dashboard")
        for name in ("paas-dashboard", "paas-control-plane", "auth"):
            with self.subTest(name):
                app, = [d for d in everything if d["kind"] == "Deployment" and d["metadata"]["name"] == name]
                docs = [d for d in everything if d["metadata"].get("namespace") == app["metadata"]["namespace"]]
                labels = {"app.kubernetes.io/name": name}
                self.assertEqual(app["spec"]["replicas"], 2)
                # An instance only leaves once its replacement answers, and after the last visits were sent to it.
                self.assertEqual(app["spec"]["strategy"], {"type": "RollingUpdate", "rollingUpdate": {"maxUnavailable": 0, "maxSurge": 1}})
                pod = app["spec"]["template"]["spec"]
                self.assertGreaterEqual(pod["containers"][0]["lifecycle"]["preStop"]["sleep"]["seconds"], 5)
                spread, = pod["topologySpreadConstraints"]
                self.assertEqual((spread["topologyKey"], spread["whenUnsatisfiable"], spread["labelSelector"]["matchLabels"]),
                                 ("kubernetes.io/hostname", "DoNotSchedule", labels))
                budget, = [d for d in docs if d["kind"] == "PodDisruptionBudget" and d["metadata"]["name"] == name]
                self.assertEqual((budget["spec"]["minAvailable"], budget["spec"]["selector"]["matchLabels"]), (1, labels))

    def test_everything_can_be_updated_at_the_same_time(self):
        # An update adds an instance of each: beyond the quota, it would wait.
        docs = build("platform-dashboard")
        quota, = [d["spec"]["hard"] for d in docs if d["kind"] == "ResourceQuota"]
        cpu = 0
        for spec in (d["spec"] for d in docs if d["kind"] == "Deployment"):
            instances = spec["replicas"] + spec["strategy"].get("rollingUpdate", {}).get("maxSurge", 0)
            limits = [str(c["resources"]["limits"]["cpu"]) for c in spec["template"]["spec"]["containers"]]
            cpu += instances * sum(int(v[:-1]) if v.endswith("m") else int(v) * 1000 for v in limits)
        self.assertLessEqual(cpu, int(quota["limits.cpu"]) * 1000)

    def test_keycloak_leaves_database_connections_to_the_others(self):
        # PostgreSQL accepts 100 connections, and three Keycloak run during an update.
        app, = [d for d in build("platform-shared") if d["kind"] == "Deployment" and d["metadata"]["name"] == "auth"]
        env = {e["name"]: e.get("value") for e in app["spec"]["template"]["spec"]["containers"][0]["env"]}
        self.assertLessEqual(3 * int(env["KC_DB_POOL_MAX_SIZE"]), 70)

    def test_links_use_https(self):
        contract = ROOT / "infra/platform-contract/examples/project-pilot.app.yaml"
        host = yaml.safe_load(contract.read_text())["ingress"]["host"]
        for issuer, url in (("letsencrypt", f"https://{host}"), ("", f"http://{host}")):
            env = {**os.environ, "PAAS_TLS_ISSUER": issuer}
            for extra in ([], ["--output", "json"]):
                out = subprocess.run(["bash", str(ROOT / "infra/scripts/paas/paas.sh"), "url", str(contract), *extra],
                                     check=True, capture_output=True, text=True, env=env).stdout
                self.assertIn(url, out)
            with mock.patch.dict(os.environ, env):
                self.assertEqual(app_readonly.app_url(host), url)


if __name__ == "__main__":
    unittest.main()
