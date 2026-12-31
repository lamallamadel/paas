#!/usr/bin/env python3
"""An app publishes its own metrics: only the declared ones are kept, under its own name. Needs Docker."""
import json
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.parse
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "infra/scripts/platform"))
import app_metrics  # noqa: E402

REQUESTS = {"title": "Requêtes", "metric": "http_requests_total", "show": "rate", "by": "status"}
LATENCY = {"title": "Temps de réponse", "metric": "http_seconds", "show": "p95", "unit": "s"}
JOBS = {"title": "Missions", "metric": "jobs", "show": "value", "alert": {"above": 50, "for": "10m"}}
APP = {"name": "api", "namespace": "project-acme", "partOf": "acme", "image": "acme/api:1", "port": 8080,
       "healthPath": "/", "service": {"port": 80}, "metrics": {"port": 9100, "charts": [REQUESTS, LATENCY, JOBS]}}


def with_metrics(**changes):
    return {**APP, "metrics": {**APP["metrics"], **changes}}


def with_chart(**changes):
    return with_metrics(charts=[{**JOBS, **changes}])


def script(name, doc, suffix, *args):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / f"x.{suffix}.yaml"
        path.write_text(yaml.safe_dump(doc))
        return subprocess.run([sys.executable, str(ROOT / "infra/scripts/platform" / name), str(path), *args],
                              capture_output=True, text=True).stdout


class Contract(unittest.TestCase):
    def test_accepted_in_both_contracts(self):
        inline = {key: value for key, value in APP.items() if key not in ("namespace", "partOf")}
        for text in (script("validate-app-contract.py", APP, "app"),
                     script("validate-project-contract.py", {"name": "acme", "apps": [inline]}, "project")):
            self.assertTrue(text.startswith("VALID"), text)

    def test_mistakes_are_refused(self):
        bad = {
            "metric": with_chart(metric='jobs"} or up{a="'),
            "title": with_chart(title="{{ query \"up\" }}"),
            "newline": with_chart(title="a\nb"),
            "show": with_chart(show="sum"),
            "by": with_chart(by="a) or vector(1"),
            "unit": with_chart(unit="{{x}}"),
            "nan": with_chart(alert={"above": float("nan"), "for": "10m"}),
            "text": with_chart(alert={"above": "1 or vector(1)", "for": "10m"}),
            "for": with_chart(alert={"above": 1, "for": "0m"}),
            "port": with_metrics(port=0),
            "path": with_metrics(path="http://elsewhere/"),
            "query": with_metrics(path="/metrics?a=b c"),
            "none": with_metrics(charts=[]),
            "too many": with_metrics(charts=[{**JOBS, "title": str(i)} for i in range(13)]),
            "twice": with_metrics(charts=[JOBS, JOBS]),
            "platform": {**APP, "scope": "platform", "namespace": "platform-shared"},
        }
        for name, app in bad.items():
            with self.subTest(name):
                self.assertTrue(app_metrics.contract_errors(app))
                self.assertTrue(script("validate-app-contract.py", app, "app").startswith("INVALID"))
                with self.assertRaises(ValueError):
                    app_metrics.files(app)


class Network(unittest.TestCase):
    def test_only_prometheus_and_only_the_declared_port(self):
        docs = [d for d in yaml.safe_load_all(script("render-app-traffic.py", APP, "app")) if d]
        policy = next(d for d in docs if d["kind"] == "NetworkPolicy")["spec"]
        self.assertEqual(policy["podSelector"], {"matchLabels": {"app.kubernetes.io/name": "api"}})
        self.assertEqual(policy["ingress"], [{
            "from": [{"namespaceSelector": {"matchLabels": {"kubernetes.io/metadata.name": "platform-observability"}},
                      "podSelector": {"matchLabels": {"app.kubernetes.io/name": "prometheus"}}}],
            "ports": [{"protocol": "TCP", "port": 9100}]}])
        service = next(d for d in docs if d["kind"] == "Service")
        self.assertEqual((service["spec"]["clusterIP"], service["spec"]["selector"]),
                         ("None", {"app.kubernetes.io/name": "api"}))

    def test_nothing_without_metrics(self):
        app = {key: value for key, value in APP.items() if key != "metrics"}
        self.assertNotIn("kind", script("render-app-traffic.py", app, "app"))


SERVER = r"""
import http.server, time
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path == "/moved":
            self.send_response(302); self.send_header("Location", "http://127.0.0.1:9100/metrics"); self.end_headers(); return
        n = int(time.time() * 100) % 10**8
        body = f'''jobs{{namespace="project-other",app="other"}} 60
http_requests_total{{status="200"}} {n}
http_requests_total{{status="500"}} 3
http_seconds_bucket{{le="0.1"}} {n // 2}
http_seconds_bucket{{le="1"}} {n}
http_seconds_bucket{{le="+Inf"}} {n}
http_seconds_sum 1
http_seconds_count {n}
paas_free_buckets 0
secret_noise 1
'''
        if self.path == "/flood": body = "".join(f'jobs{{id="{i}"}} 1\n' for i in range(3000))
        self.send_response(200); self.end_headers(); self.wfile.write(body.encode())
http.server.HTTPServer(("0.0.0.0", 9100), H).serve_forever()
"""


class RealPrometheus(unittest.TestCase):
    """The real configuration of the platform, with an app that lies about its name."""

    @classmethod
    def setUpClass(cls):
        folder = ROOT / "infra/k3s/projects/platform-observability/prometheus"
        deployment = yaml.safe_load((folder / "deployment.yaml").read_text())["spec"]["template"]["spec"]
        container = deployment["containers"][0]
        cls.config = next(yaml.safe_load_all((folder / "configmap.yaml").read_text()))["data"]
        mounts = {m["name"]: m["mountPath"] for m in container["volumeMounts"]}
        volume = next(v for v in deployment["volumes"] if v.get("configMap", {}).get("name") == "prometheus-apps")
        cls.tmp = tempfile.TemporaryDirectory()
        work = Path(cls.tmp.name)
        work.chmod(0o755)
        cls.apps = work / "apps"
        for name in ("config", "apps"):
            (work / name).mkdir(mode=0o755)
        # Nothing of the cluster exists here; the test must not wait 30 seconds between two measures.
        main = yaml.safe_load(cls.config["prometheus.yml"])
        main["global"] = {"scrape_interval": "1s", "evaluation_interval": "1s"}
        main["scrape_configs"] = main["scrape_configs"][:1]
        main.pop("alerting")
        (work / "config/prometheus.yml").write_text(yaml.safe_dump(main))
        (work / "config/rules.yml").write_text(cls.config["rules.yml"])
        (work / "server.py").write_text(SERVER)
        cls.name = f"paas-metrics-test-{int(time.time())}"
        start = ["docker", "run", "-d", "--rm", "--network"]
        subprocess.run([*start, "none", "--name", f"{cls.name}-app", "-v", f"{work}/server.py:/s.py:ro",
                        "python:3.12-alpine", "python", "/s.py"], check=True, capture_output=True)
        subprocess.run([*start, f"container:{cls.name}-app", "--name", cls.name,
                        "-v", f"{work}/config:{mounts['config']}:ro", "-v", f"{work}/apps:{mounts[volume['name']]}:ro",
                        container["image"], *[a for a in container["args"] if "retention" not in a],
                        "--config.auto-reload-interval=1s"], check=True, capture_output=True)

    @classmethod
    def tearDownClass(cls):
        subprocess.run(["docker", "rm", "-f", cls.name, f"{cls.name}-app"], capture_output=True)
        cls.tmp.cleanup()

    def publish(self, app, path=None):
        """What the control plane writes in the cluster, with a fixed address instead of a name."""
        for old in self.apps.iterdir():
            old.unlink()
        for name, text in app_metrics.files(app).items():
            if name.endswith(".scrape.yml"):
                doc = yaml.safe_load(text)
                job = doc["scrape_configs"][0]
                job["static_configs"] = [{"targets": ["127.0.0.1:9100"]}]
                job.pop("dns_sd_configs")
                if path:
                    job["metrics_path"] = path
                text = yaml.safe_dump(doc)
            text = text.replace("[5m]", "[10s]").replace("for: 10m", "for: 1s")
            (self.apps / name).write_text(text)
            (self.apps / name).chmod(0o644)

    def get(self, path):
        out = subprocess.run(["docker", "exec", self.name, "wget", "-qO-", f"http://127.0.0.1:9090{path}"],
                             capture_output=True, text=True).stdout
        return json.loads(out)["data"] if out else {}

    def query(self, text):
        return self.get("/api/v1/query?" + urllib.parse.urlencode({"query": text})).get("result", [])

    def until(self, check, seconds=25):
        end = time.time() + seconds
        while time.time() < end:
            value = check()
            if value:
                return value
            time.sleep(0.5)
        self.fail("nothing after %s s\n%s" % (seconds, subprocess.run(
            ["docker", "logs", "--tail", "8", self.name], capture_output=True, text=True).stderr))

    def health(self):
        targets = self.get("/api/v1/targets?state=active").get("activeTargets", [])
        return next(((t["health"], t["lastError"]) for t in targets if t["labels"]["job"] == app_metrics.job(APP)), None)

    def test_the_life_of_the_metrics_of_an_app(self):
        # Published while Prometheus runs: it reads them without a restart.
        self.publish(APP)
        found = self.until(lambda: self.query("app:jobs"))
        self.assertEqual([(m["metric"]["namespace"], m["metric"]["app"], m["value"][1]) for m in found],
                         [("project-acme", "api", "60")])
        names = {m["metric"]["__name__"] for m in self.query('{job="%s"}' % app_metrics.job(APP))}
        # Prometheus adds its own series, and ALERTS as soon as the threshold is passed.
        self.assertEqual({n for n in names if not n.startswith(("up", "scrape_", "ALERTS"))},
                         {"app:jobs", "app:http_requests_total", "app:http_seconds_bucket"})
        self.assertEqual(self.query("paas_free_buckets"), [])

        by_status = self.until(lambda: [m for m in self.query(app_metrics.query(APP, REQUESTS, "10s"))
                                        if float(m["value"][1]) > 0])
        self.assertEqual(by_status[0]["metric"], {"status": "200"})
        p95 = self.until(lambda: self.query(app_metrics.query(APP, LATENCY, "10s")))
        self.assertGreater(float(p95[0]["value"][1]), 0.1)

        alert = self.until(lambda: [a for a in self.get("/api/v1/alerts").get("alerts", [])
                                    if a["state"] == "firing" and a["labels"]["alertname"] == "SeuilDepasse"])[0]
        self.assertEqual(alert["annotations"]["summary"],
                         "Missions, api (project-acme) : 60, au-dessus du seuil de 50.")

        # An app that floods, or that sends Prometheus elsewhere, is refused as a whole.
        for path, words in (("/flood", "limit"), ("/moved", "302")):
            self.publish(APP, path)
            error = self.until(lambda: (self.health() or ("", ""))[0] == "down" and words in self.health()[1]
                               and self.health()[1])
            self.assertIn(words, error)

        # Without its files, nothing is read any more.
        for old in self.apps.iterdir():
            old.unlink()
        self.until(lambda: self.health() is None)
        self.assertEqual(self.query("prometheus_config_last_reload_successful")[0]["value"][1], "1")


if __name__ == "__main__":
    unittest.main()
