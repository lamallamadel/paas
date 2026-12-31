#!/usr/bin/env python3
"""An outage of the staging sends an e-mail, and no address is published. Needs Docker."""
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
OVERLAY = ROOT / "infra/k3s/environments/staging/platform-observability"
SCENARIOS = ROOT / "infra/scripts/ci/alerts.test.yml"


class Alerts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        text = subprocess.run(["kubectl", "kustomize", str(OVERLAY)], check=True, capture_output=True, text=True).stdout
        cls.docs = [d for d in yaml.safe_load_all(text) if d]
        cls.prometheus = cls.find("ConfigMap", "prometheus-config")["data"]

    @classmethod
    def find(cls, kind, name):
        return next(d for d in cls.docs if (d["kind"], d["metadata"]["name"]) == (kind, name))

    def image(self, name):
        return self.find("Deployment", name)["spec"]["template"]["spec"]["containers"][0]["image"]

    def run_tool(self, image, tool, files, *args):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp).chmod(0o755)
            for name, content in files.items():
                (Path(tmp) / name).write_text(content)
            result = subprocess.run(["docker", "run", "--rm", "--network", "none", "-v", f"{tmp}:/w:ro", "-w", "/w",
                                     "--entrypoint", tool, image, *args], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_outages_raise_the_right_alerts(self):
        self.run_tool(self.image("prometheus"), "promtool",
                      {"rules.yml": self.prometheus["rules.yml"], "test.yml": SCENARIOS.read_text()},
                      "test", "rules", "test.yml")

    def test_every_alert_has_a_scenario(self):
        rules = [r["alert"] for g in yaml.safe_load(self.prometheus["rules.yml"])["groups"] for r in g["rules"]]
        tested = {a["alertname"] for t in yaml.safe_load(SCENARIOS.read_text())["tests"] for a in t["alert_rule_test"]}
        self.assertEqual(set(rules), tested)

    def test_the_metrics_of_the_rules_are_collected(self):
        needed = set(re.findall(r"\b(?:kube|container|certmanager)_\w+", self.prometheus["rules.yml"]))
        config = yaml.safe_load(self.prometheus["prometheus.yml"])
        kept = [r["regex"] for j in config["scrape_configs"] for r in j.get("metric_relabel_configs", [])
                if r["action"] == "keep" and r["source_labels"] == ["__name__"]]
        for name in needed:
            self.assertTrue(any(re.fullmatch(k, name) for k in kept), name)

    def test_the_mail_configuration_is_valid(self):
        config = self.find("ConfigMap", "alertmanager-config")["data"]["alertmanager.yml"]
        self.run_tool(self.image("alertmanager"), "amtool",
                      {"alertmanager.yml": config.replace("__EMAIL__", "someone@example.com")},
                      "check-config", "alertmanager.yml")

    def test_no_address_and_no_password_in_the_repository(self):
        text = yaml.safe_dump_all(self.docs)
        self.assertEqual(set(re.findall(r"[\w.+-]+@(?!sha256)[\w-]+\.\w+", text)), {"onboarding@resend.dev"})
        self.assertNotIn("smtp_auth_password:", text)

    def test_the_state_of_the_cluster_is_read_without_the_secrets(self):
        rules = self.find("ClusterRole", "platform-kube-state-metrics")["rules"]
        self.assertEqual({v for r in rules for v in r["verbs"]}, {"list", "watch"})
        self.assertFalse({"secrets", "configmaps", "*"} & {x for r in rules for x in r["resources"]})


if __name__ == "__main__":
    unittest.main()
