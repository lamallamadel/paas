#!/usr/bin/env python3
"""The images of the platform follow docs/conventions/IMAGE-TAG-POLICY.md. Offline."""
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SPEC = importlib.util.spec_from_file_location("image_tags", ROOT / "infra/scripts/ci/check-image-tags.py")
image_tags = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(image_tags)


class AnyEnvironment(unittest.TestCase):
    def test_refuses_latest_and_a_missing_tag(self):
        for image in ("nginx:latest", "nginx", "registry.local:5000/team/api"):
            self.assertIsNotNone(image_tags.problem(image, staging=False), image)

    def test_accepts_a_version_a_digest_and_dev(self):
        for image in ("nginx:1.27", "registry.local:5000/api:2", "ghcr.io/lamallamadel/paas-dashboard:dev",
                      "ghcr.io/x/y@sha256:" + "a" * 64):
            self.assertIsNone(image_tags.problem(image, staging=False), image)


class Staging(unittest.TestCase):
    def test_our_images_need_a_commit_or_a_digest(self):
        for image in ("ghcr.io/lamallamadel/paas-dashboard:dev", "ghcr.io/lamallamadel/paas-dashboard:main",
                      "ghcr.io/lamallamadel/paas-dashboard:1"):
            self.assertIsNotNone(image_tags.problem(image, staging=True), image)
        for image in ("ghcr.io/lamallamadel/paas-dashboard:sha-85fd29c", "ghcr.io/lamallamadel/paas-dashboard:v1.2.3",
                      "ghcr.io/lamallamadel/aether-ui@sha256:" + "b" * 64):
            self.assertIsNone(image_tags.problem(image, staging=True), image)

    def test_the_images_of_others_need_a_version(self):
        self.assertIsNotNone(image_tags.problem("redis:alpine", staging=True))
        self.assertIsNone(image_tags.problem("redis:7.4-alpine", staging=True))


class Search(unittest.TestCase):
    def test_finds_images_of_containers_and_of_settings(self):
        doc = {"spec": {"initContainers": [{"image": "a:1"}],
                        "containers": [{"image": "b:2", "env": [{"name": "PAAS_BACKUP_IMAGE", "value": "c:3"}]}]},
               "data": {"PAAS_BACKUP_IMAGE": "d:4", "OTHER": "e:5"}}
        self.assertEqual(sorted(image_tags.images(doc)), ["a:1", "b:2", "c:3", "d:4"])


if __name__ == "__main__":
    unittest.main()
