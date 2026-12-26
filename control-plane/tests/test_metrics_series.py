#!/usr/bin/env python3
"""Metrics of one app must not include the pods of another app."""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))

from paas_control_plane.app_metrics_series import ALLOWED_METRICS, _metric_query  # noqa: E402


class PodSelector(unittest.TestCase):
    def test_only_matches_pods_of_the_app(self):
        for metric in sorted(ALLOWED_METRICS):
            with self.subTest(metric=metric):
                query = _metric_query(metric, "project-acme", "api")
                # Prometheus anchors regular expressions on both sides.
                pattern = re.search(r'pod=~"([^"]+)"', query).group(1)
                self.assertTrue(re.fullmatch(pattern, "api-7c9f8d6b5-x2k4p"))
                self.assertFalse(re.fullmatch(pattern, "api-gateway-7c9f8d6b5-x2k4p"))
                self.assertFalse(re.fullmatch(pattern, "apiary-7c9f8d6b5-x2k4p"))


if __name__ == "__main__":
    unittest.main()
