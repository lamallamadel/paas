#!/usr/bin/env python3
"""The observability stack answers the questions of the dashboard, and cannot fill the disks."""
import re
import subprocess
import sys
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))
from paas_control_plane.app_metrics_series import RANGE_SECONDS, _metric_query  # noqa: E402

OVERLAY = ROOT / "infra/k3s/environments/staging/platform-observability"


def seconds(text):
    return int(text[:-1]) * {"h": 3600, "d": 86400}[text[-1]]


class Observability(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        text = subprocess.run(["kubectl", "kustomize", str(OVERLAY)], check=True, capture_output=True, text=True).stdout
        cls.docs = [d for d in yaml.safe_load_all(text) if d]

    def find(self, kind, name):
        return next(d for d in self.docs if (d["kind"], d["metadata"]["name"]) == (kind, name))

    def test_prometheus_keeps_the_metrics_of_the_dashboard(self):
        config = yaml.safe_load(self.find("ConfigMap", "prometheus-config")["data"]["prometheus.yml"])
        job = next((j for j in config["scrape_configs"] if j.get("metrics_path") == "/metrics/cadvisor"), None)
        self.assertIsNotNone(job, "the containers are not measured")
        keep = next(r["regex"] for r in job["metric_relabel_configs"] if r.get("action") == "keep")
        for metric in ("cpu", "memory", "network_rx", "network_tx"):
            name = re.search(r"container_\w+", _metric_query(metric, "ns", "app")).group()
            self.assertTrue(re.fullmatch(keep, name), name)

    def test_history_is_limited_and_covers_the_ranges_of_the_dashboard(self):
        longest = max(RANGE_SECONDS.values())
        args = self.find("Deployment", "prometheus")["spec"]["template"]["spec"]["containers"][0]["args"]
        flags = dict(a.lstrip("-").split("=", 1) for a in args if "=" in a)
        self.assertGreaterEqual(seconds(flags["storage.tsdb.retention.time"]), longest)
        self.assertIn("storage.tsdb.retention.size", flags)
        loki = yaml.safe_load(self.find("ConfigMap", "loki-config")["data"]["loki.yaml"])
        self.assertTrue(loki["compactor"]["retention_enabled"])
        self.assertGreaterEqual(seconds(loki["limits_config"]["retention_period"]), longest)

    def test_staging_has_no_placeholder_and_no_second_interface(self):
        self.assertNotIn("REPLACE_ME", yaml.safe_dump_all(self.docs))
        self.assertEqual([d["kind"] for d in self.docs if "grafana" in d["metadata"]["name"]], [])

    def test_only_the_log_collector_reads_the_nodes(self):
        for doc in self.docs:
            if doc["kind"] not in ("Deployment", "DaemonSet"):
                continue
            volumes = {v["name"]: v["hostPath"]["path"] for v in doc["spec"]["template"]["spec"].get("volumes", []) if "hostPath" in v}
            self.assertEqual(sorted(volumes.values()),
                             ["/var/lib/alloy", "/var/log/pods"] if doc["metadata"]["name"] == "alloy" else [])
            for container in doc["spec"]["template"]["spec"]["containers"]:
                self.assertIn("limits", container["resources"], doc["metadata"]["name"])
                for mount in container.get("volumeMounts", []):
                    if volumes.get(mount["name"]) == "/var/log/pods":
                        self.assertTrue(mount.get("readOnly"))


if __name__ == "__main__":
    unittest.main()
