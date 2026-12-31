#!/usr/bin/env python3
"""Each kubectl takes about 50 MB: many pages open at once must not exhaust the memory of the server."""
import subprocess
import sys
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))
from paas_control_plane import k8s_runtime  # noqa: E402

KUBECTL_MB = 55
PYTHON_MB = 80
# Logs that users follow keep their own kubectl open.
FOLLOWED_LOGS = 5


class KubectlLimit(unittest.TestCase):
    def peak(self):
        lock, running, highest = threading.Lock(), 0, 0

        def fake_run(*_args, **_kwargs):
            nonlocal running, highest
            with lock:
                running += 1
                highest = max(highest, running)
            time.sleep(0.02)
            with lock:
                running -= 1
            return subprocess.CompletedProcess([], 0, "{}", "")

        with mock.patch.object(k8s_runtime, "kubeconfig", return_value="/x"), \
                mock.patch.object(k8s_runtime.subprocess, "run", fake_run), ThreadPoolExecutor(30) as pool:
            answers = list(pool.map(lambda _: k8s_runtime.run_kubectl(ROOT, ["get", "pods"]), range(60)))
        self.assertEqual(answers, [(0, "{}", "")] * 60)
        return highest

    def test_the_server_stays_within_its_memory(self):
        text = (ROOT / "infra/k3s/projects/platform-dashboard/deployment-control-plane.yaml").read_text()
        container = yaml.safe_load(text)["spec"]["template"]["spec"]["containers"][0]
        limit = int(container["resources"]["limits"]["memory"].removesuffix("Mi"))
        self.assertLessEqual(PYTHON_MB + (self.peak() + FOLLOWED_LOGS) * KUBECTL_MB, limit)

    def ask(self, questions, answer=(0, '{"items": []}', "")):
        """Ask everything at the same time; the cluster only answers once all the questions are waiting."""
        started, asked = threading.Event(), []

        def slow(_root, args, **_options):
            asked.append(args)
            started.wait(0.3)
            return answer

        with mock.patch.object(k8s_runtime, "run_kubectl", slow), ThreadPoolExecutor(len(questions)) as pool:
            return list(pool.map(lambda args: k8s_runtime.shared_kubectl_json(ROOT, args), questions)), asked

    def test_the_same_question_at_the_same_time_is_asked_once(self):
        answers, asked = self.ask([["get", "pods"]] * 5 + [["get", "svc"]])
        self.assertEqual(answers, [({"items": []}, None)] * 6)
        self.assertEqual(sorted(asked), [["get", "pods"], ["get", "svc"]])

    def test_a_finished_answer_is_never_kept(self):
        for _ in range(2):
            self.assertEqual(len(self.ask([["get", "pods"]])[1]), 1)

    def test_everyone_gets_the_failure(self):
        answers, _asked = self.ask([["get", "pods"]] * 3, (1, "", "connection refused"))
        self.assertEqual(answers, [(None, "connection refused")] * 3)

    def test_an_update_fits_in_the_cpu_quota(self):
        cores = lambda value: float(value[:-1]) / 1000 if value.endswith("m") else float(value)
        folder = ROOT / "infra/k3s/projects/platform-dashboard"
        total = 0.0
        for path in folder.glob("deployment*.yaml"):
            spec = yaml.safe_load(path.read_text())["spec"]
            extra = 0 if (spec.get("strategy") or {}).get("type") == "Recreate" else 1
            pod_spec = spec["template"]["spec"]
            pod = max(sum(cores(c["resources"]["limits"]["cpu"]) for c in pod_spec["containers"]),
                      max((cores(((c.get("resources") or {}).get("limits") or {}).get("cpu", "500m"))
                           for c in pod_spec.get("initContainers") or []), default=0))
            total += pod * (spec.get("replicas", 1) + extra)
        quota = yaml.safe_load((folder / "resourcequota.yaml").read_text())["spec"]["hard"]["limits.cpu"]
        self.assertLessEqual(total, float(quota))

    def test_a_failure_gives_its_place_back(self):
        with mock.patch.object(k8s_runtime, "kubeconfig", return_value="/x"), \
                mock.patch.object(k8s_runtime.subprocess, "run", side_effect=subprocess.TimeoutExpired("kubectl", 1)):
            for _ in range(20):
                with self.assertRaises(subprocess.TimeoutExpired):
                    k8s_runtime.run_kubectl(ROOT, ["get", "pods"])
        self.assertGreater(self.peak(), 1)


if __name__ == "__main__":
    unittest.main()
