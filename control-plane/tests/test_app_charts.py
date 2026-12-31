#!/usr/bin/env python3
"""The metrics of an app follow its deployments, and its charts only show its own measures."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "control-plane/src")]
os.environ.pop("DATABASE_URL", None)

from paas_control_plane import app_charts, app_operations, project_operations  # noqa: E402
from paas_control_plane.rollout import Rollout  # noqa: E402

APP = {"name": "api", "namespace": "project-acme", "image": "acme/api:1", "port": 8080, "healthPath": "/",
       "replicas": 1, "service": {"port": 80},
       "metrics": {"charts": [{"title": "Requêtes", "metric": "requests_total", "show": "rate", "by": "status"},
                              {"title": "Missions", "metric": "jobs", "unit": "tâches", "alert": {"above": 5}}]}}
PLAIN = {key: value for key, value in APP.items() if key != "metrics"}
KEYS = {"project-acme.api.scrape.yml", "project-acme.api.rules.yml"}


class Cluster:
    """The ConfigMap read by Prometheus, and what is applied or deleted."""

    def __init__(self, data=None, monitored=True):
        self.data, self.monitored, self.calls, self.broken = dict(data or {}), monitored, [], False

    def __call__(self, root, args, **_):
        self.calls.append(args)
        if "prometheus-apps" in args:
            if self.broken:
                return 1, "", "connection refused"
            if not self.monitored:
                return 1, "", 'Error from server (NotFound): namespaces "platform-observability" not found'
            if "patch" in args:
                for key, value in json.loads(args[args.index("-p") + 1])["data"].items():
                    self.data.pop(key, None) if value is None else self.data.update({key: value})
                return 0, "patched", ""
            return 0, json.dumps({"data": self.data} if self.data else {}), ""
        return 0, "", ""

    def writes(self):
        return [args for args in self.calls if "patch" in args]


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.contract = self.root / "api.app.yaml"
        self.cluster = Cluster()

    def patch(self, target, **changes):
        for name, value in changes.items():
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def deploy(self, app, failure=None):
        self.contract.write_text(yaml.safe_dump(app))
        ok = lambda *a, **k: (0, "", "")  # noqa: E731
        self.patch(app_charts, run_kubectl=self.cluster)
        self.patch(app_operations, run_kubectl=self.cluster, find_app_contract=lambda *a: self.contract,
                   project_of=lambda *a: None, _validate_app=ok, _render_app=ok, _create_pull_secret=ok,
                   rendered_workloads=lambda text: [], record_revision=mock.Mock(), forget_unused=mock.Mock(),
                   wait_for_rollout=lambda *a: Rollout({"reason": "crash", "workload": "api"} if failure else None, {}),
                   failure_text=lambda failure: "crash")
        return app_operations.deploy_app_json(self.root, "api")


class Publication(Case):
    def test_a_deployment_publishes_then_removes(self):
        self.cluster.data["project-other.api.scrape.yml"] = "kept"
        self.assertTrue(self.deploy(APP)["success"])
        self.assertEqual(set(self.cluster.data), KEYS | {"project-other.api.scrape.yml"})

        self.deploy(APP)
        self.assertEqual(len(self.cluster.writes()), 1, "nothing changed, nothing to write")

        self.deploy(PLAIN)
        self.assertEqual(set(self.cluster.data), {"project-other.api.scrape.yml"})
        # The access that was open for Prometheus is taken back.
        deleted = next(args for args in self.cluster.calls if "delete" in args)
        self.assertEqual(deleted[:3], ["-n", "project-acme", "delete"])
        self.assertIn("networkpolicy/api-paas-metrics", deleted)

    def test_a_failed_deployment_changes_nothing(self):
        self.deploy(APP, failure=True)
        self.assertEqual(self.cluster.data, {})

    def test_the_metrics_never_make_a_deployment_fail(self):
        self.cluster.broken = True
        result = self.deploy(APP)
        self.assertTrue(result["success"])
        self.assertIn("WARNING", result["output"])

    def test_without_monitoring_only_the_apps_with_metrics_are_warned(self):
        self.cluster.monitored = False
        self.assertNotIn("WARNING", self.deploy(PLAIN)["output"])
        self.assertIn("Prometheus", self.deploy(APP)["output"])

    def test_a_project_publishes_its_apps(self):
        self.patch(app_charts, run_kubectl=self.cluster)
        app_charts.publish(self.root, [APP, {**PLAIN, "name": "web"}])
        self.assertEqual(set(self.cluster.data), KEYS)
        app_charts.withdraw_project(self.root, "project-acme")
        self.assertEqual(self.cluster.data, {})

    def test_deleting_the_app_or_the_project_removes_the_metrics(self):
        self.patch(app_charts, run_kubectl=self.cluster)
        others = {"project-acme.web.scrape.yml": "x", "project-acme-2.api.scrape.yml": "x"}
        self.cluster.data = {**dict.fromkeys(KEYS, "x"), **others}
        self.contract.write_text(yaml.safe_dump(APP))
        ok = lambda *a, **k: (0, "", "")  # noqa: E731

        def render(root, path, out_dir, *options):
            out_dir.mkdir(parents=True)
            return 0, "", ""

        self.patch(app_operations, run_kubectl=ok, find_app_contract=lambda *a: self.contract, _render_app=render,
                   delete_hook=mock.Mock(), forget_app=mock.Mock())
        self.assertTrue(app_operations.delete_app_json(self.root, "api")["success"])
        self.assertEqual(self.cluster.data, others)

        project = self.root / "acme.project.yaml"
        project.write_text(yaml.safe_dump({"name": "acme"}))
        self.patch(project_operations, run_kubectl=ok, find_project_contract=lambda *a: project,
                   _render_project=lambda root, path, out_dir: render(root, path, out_dir))
        self.assertTrue(project_operations.delete_project_json(self.root, "acme")["success"])
        self.assertEqual(set(self.cluster.data), {"project-acme-2.api.scrape.yml"})


class Charts(Case):
    def read(self, app, results=None, targets=None, error=None, range_name="1h"):
        self.contract.write_text(yaml.safe_dump(app))
        self.asked = []

        def ask(path, params):
            self.asked.append((path, params))
            if error:
                raise OSError(error)
            if path == "targets":
                return {"activeTargets": targets or []}
            return {"result": (results or {}).get("p" if "requests" in params["query"] else "j", [])}

        self.patch(app_charts, ask_prometheus=ask, find_app_contract=lambda *a: self.contract)
        return app_charts.app_charts_json(self.root, "api", range_name=range_name)

    def test_one_curve_for_each_value_of_the_label(self):
        up = [{"health": "up", "lastError": ""}]
        result = self.read(APP, {"p": [{"metric": {"status": "500"}, "values": [[1, "2"]]},
                                       {"metric": {"status": "200"}, "values": [[1, "9"]]}],
                                 "j": [{"metric": {}, "values": [[1, "4"]]}]}, up)
        requests, jobs = result["charts"]
        self.assertEqual(result["state"], "ok")
        self.assertEqual([s["label"] for s in requests["series"]], ["200", "500"])
        self.assertEqual((jobs["series"], jobs["unit"], jobs["above"]),
                         ([{"label": "", "values": [[1, "4"]]}], "tâches", 5))
        for path, params in self.asked:
            if path == "query_range":
                self.assertIn('namespace="project-acme",app="api"', params["query"])
            else:
                self.assertEqual(params["scrapePool"], "app/project-acme/api")

    def test_only_the_highest_curves_are_shown(self):
        many = [{"metric": {"status": f"{i:02}"}, "values": [[1, "NaN"], [2, str(i)]]} for i in range(10)]
        chart = self.read(APP, {"p": many})["charts"][0]
        self.assertEqual([s["label"] for s in chart["series"]], ["05", "06", "07", "08", "09"])
        self.assertEqual(chart["hidden"], 5)

    def test_the_reason_when_there_is_nothing(self):
        self.assertEqual(self.read(PLAIN), {"name": "api", "range": "1h", "state": "none", "error": None,
                                            "public": False, "charts": []})
        self.assertEqual(self.read(APP)["state"], "waiting")
        down = self.read(APP, targets=[{"health": "down", "lastError": "connection refused"}])
        self.assertEqual((down["state"], down["error"]), ("unreadable", "connection refused"))
        self.assertEqual(self.read(APP, error="no route")["state"], "unavailable")

    def test_a_long_range_does_not_miss_measures_between_two_points(self):
        self.read(APP, range_name="7d")
        query, step = next((p["query"], p["step"]) for path, p in self.asked if path == "query_range")
        self.assertIn("[1800s]", query)
        self.assertEqual(step, "1800s")

    def test_says_when_the_metrics_are_public(self):
        ingress = {"host": "api.dev.local"}
        self.assertTrue(self.read({**APP, "ingress": ingress})["public"])
        private = {**APP, "ingress": ingress, "metrics": {**APP["metrics"], "port": 9100}}
        self.assertFalse(self.read(private)["public"])


if __name__ == "__main__":
    unittest.main()
