#!/usr/bin/env python3
"""An image build runs code of the project: it must see no credential of the platform."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
RENDERER = ROOT / "infra/scripts/platform/render-build-job.py"
SOURCE = {"type": "git", "repo": "https://github.com/acme/shop.git", "registry": "ghcr.io/acme/shop"}
IMAGE = "ghcr.io/acme/shop:build-1"


def render(**source):
    app = {"name": "shop", "namespace": "project-acme", "port": 8080, "source": {**SOURCE, **source}}
    with tempfile.NamedTemporaryFile("w", suffix=".app.yaml") as handle:
        yaml.safe_dump(app, handle)
        handle.flush()
        return subprocess.run([sys.executable, str(RENDERER), handle.name, "--image", IMAGE, "--id", "1"],
                              capture_output=True, text=True)


def job(**source):
    result = render(**source)
    if result.returncode:
        raise AssertionError(result.stderr)
    return yaml.safe_load(result.stdout)


def steps(doc):
    spec = doc["spec"]["template"]["spec"]
    return {c["name"]: c for c in spec["initContainers"] + spec["containers"]}


def env(container):
    return {e["name"]: e for e in container.get("env", [])}


class BuildJob(unittest.TestCase):
    def test_runs_outside_the_project(self):
        doc = job()
        self.assertEqual(doc["metadata"]["namespace"], "platform-builds")
        labels = doc["metadata"]["labels"]
        self.assertEqual((labels["app.kubernetes.io/name"], labels["purpose"], labels["paas.build/namespace"]),
                         ("shop", "build", "project-acme"))
        spec = doc["spec"]["template"]["spec"]
        self.assertIs(spec["automountServiceAccountToken"], False)
        self.assertNotIn("shareProcessNamespace", spec)

    def test_steps_run_in_order(self):
        spec = job()["spec"]["template"]["spec"]
        self.assertEqual([c["name"] for c in spec["initContainers"]], ["clone", "bases", "build"])
        self.assertEqual([c["name"] for c in spec["containers"]], ["push"])

    def test_the_dockerfile_sees_no_credential(self):
        doc = job()
        build = steps(doc)["build"]
        self.assertNotIn("secret", json.dumps(build).lower())
        mounted = {m["name"] for m in build["volumeMounts"]}
        secrets = {v["name"] for v in doc["spec"]["template"]["spec"]["volumes"] if "secret" in v}
        self.assertTrue(secrets)
        self.assertFalse(mounted & secrets)
        self.assertIn("--no-push", build["args"])

    def test_private_base_images_are_fetched_by_a_step_that_runs_no_project_code(self):
        doc = job(context="services/api", dockerfile="docker/Dockerfile.prod")
        bases, build = steps(doc)["bases"], steps(doc)["build"]
        volumes = {v["name"]: v for v in doc["spec"]["template"]["spec"]["volumes"]}
        used = [volumes[m["name"]]["secret"] for m in bases["volumeMounts"] if "secret" in volumes[m["name"]]]
        self.assertEqual(used, [{"secretName": "registry-pull", "optional": True}])
        self.assertIn("--dockerfile=/kaniko/build/src/services/api/docker/Dockerfile.prod", bases["args"])
        cache = next(a for a in bases["args"] if a.startswith("--cache-dir="))
        self.assertIn(cache, build["args"])
        self.assertIn("--cache=true", build["args"])
        # Otherwise the digest of a multi-platform image is not found again.
        for step in (bases, build):
            self.assertEqual(env(step)["FF_KANIKO_CACHE_IMAGE_INDEX"]["value"], "true")
        # Nothing reuses the layers: do not write them twice on the disk of the server.
        self.assertIn("--cache-run-layers=false", build["args"])
        # Layers are not published: only the push step may write to a registry.
        self.assertIn("--cache-repo=oci:/kaniko/build/layers", build["args"])

    def test_the_git_token_only_goes_to_github(self):
        self.assertIn("GIT_TOKEN", env(steps(job())["clone"]))
        for repo in ("https://git.example.com/acme/shop.git", "https://github.com.example.com/acme/shop"):
            self.assertNotIn("GIT_TOKEN", env(steps(job(repo=repo))["clone"]), repo)

    def test_branch_tag_and_commit(self):
        for ref in ("main", "feature/login", "v1.2.0", "a" * 40):
            self.assertEqual(env(steps(job(ref=ref))["clone"])["REF"]["value"], ref)
        self.assertEqual(env(steps(job())["clone"])["REF"]["value"], "main")

    def test_values_are_never_part_of_a_script(self):
        script = " ".join(steps(job(ref="feature/login"))["clone"]["command"])
        self.assertNotIn("feature/login", script)
        self.assertNotIn("acme", script)

    def test_context_and_dockerfile(self):
        args = steps(job(context="services/api", dockerfile="docker/Dockerfile.prod"))["build"]["args"]
        self.assertIn("--context-sub-path=services/api", args)
        self.assertIn("--dockerfile=docker/Dockerfile.prod", args)
        self.assertFalse([a for a in steps(job())["build"]["args"] if a.startswith("--context-sub-path")])

    def test_unsafe_values_are_refused(self):
        for bad in ({"repo": "http://github.com/acme/shop"}, {"repo": "https://user:pw@github.com/acme/shop"},
                    {"repo": "https://github.com/acme/shop#x"}, {"repo": "file:///etc"},
                    {"ref": "--upload-pack=x"}, {"ref": "a b"}, {"ref": "main:refs/heads/x"}, {"ref": "a..b"},
                    {"context": "../other"}, {"context": "/etc"}, {"dockerfile": "../Dockerfile"},
                    {"dockerfile": "/etc/passwd"}, {"timeoutMinutes": 0}, {"timeoutMinutes": 61}):
            result = render(**bad)
            self.assertNotEqual(result.returncode, 0, bad)
            self.assertIn("source.", result.stderr, bad)
            self.assertNotIn("Traceback", result.stderr, bad)

    def test_time_limit(self):
        self.assertEqual(job()["spec"]["activeDeadlineSeconds"], 20 * 60)
        self.assertEqual(job(timeoutMinutes=45)["spec"]["activeDeadlineSeconds"], 45 * 60)
        self.assertEqual(job()["spec"]["backoffLimit"], 0)

    def test_images_are_pinned_and_containers_limited(self):
        for name, step in steps(job()).items():
            self.assertRegex(step["image"], r"@sha256:[0-9a-f]{64}$", name)
            self.assertIn("memory", step["resources"]["limits"], name)
            self.assertIs(step["securityContext"]["allowPrivilegeEscalation"], False, name)

    def test_long_names_fit(self):
        self.assertLessEqual(len(job()["metadata"]["name"]), 63)

    def test_the_digest_is_reported(self):
        push = steps(job())["push"]
        self.assertIn(IMAGE, push["args"])
        self.assertIn("--image-refs=/dev/termination-log", push["args"])


if __name__ == "__main__":
    unittest.main()
