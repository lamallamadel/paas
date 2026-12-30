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

    def test_a_failure_gives_its_place_back(self):
        with mock.patch.object(k8s_runtime, "kubeconfig", return_value="/x"), \
                mock.patch.object(k8s_runtime.subprocess, "run", side_effect=subprocess.TimeoutExpired("kubectl", 1)):
            for _ in range(20):
                with self.assertRaises(subprocess.TimeoutExpired):
                    k8s_runtime.run_kubectl(ROOT, ["get", "pods"])
        self.assertGreater(self.peak(), 1)


if __name__ == "__main__":
    unittest.main()
