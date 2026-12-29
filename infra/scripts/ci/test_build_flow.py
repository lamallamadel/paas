#!/usr/bin/env python3
"""From the contract to the built image: where builds run, and who receives which credential."""
import json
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
DIGEST = "ghcr.io/acme/shop@sha256:" + "a" * 64
APP = {"name": "shop", "namespace": "project-acme", "image": "<will-be-set-by-build>", "port": 8080,
       "source": {"type": "git", "repo": "https://github.com/acme/shop.git", "registry": "ghcr.io/acme"}}
KUBECTL = r"""#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
data = sys.stdin.read() if "-" in args else ""
with open(os.environ["LOG"], "a") as log:
    log.write(json.dumps({"args": args, "input": data}) + "\n")
state = os.environ.get("STATE", "ok")
if "job" in " ".join(args) and "get" in args and "pods" not in args:
    seen = open(os.environ["LOG"]).read().count('"get", "job/')
    if state == "ok" and seen == 1:
        sys.exit("connection refused")  # the API restarts during the build
    failed = {"type": "Failed", "status": "True", "reason": "DeadlineExceeded" if state == "late" else "BackoffLimitExceeded"}
    done = {"type": "Complete", "status": "True"}
    print(json.dumps({"status": {"conditions": [done if state == "ok" else failed]}}))
elif "pods" in args:
    code = 0 if state == "ok" else 1
    print(json.dumps({"items": [] if state == "late" else [{"metadata": {"name": "p"}, "status": {
        "initContainerStatuses": [{"name": "clone", "state": {"terminated": {"exitCode": 0}}},
                                  {"name": "build", "state": {"terminated": {"exitCode": code}}}],
        "containerStatuses": [{"name": "push", "state": {"terminated": {"exitCode": 0, "message": os.environ["DIGEST"]}}}]}}]}))
elif "logs" in args:
    print("npm ERR! missing script: build")
"""


def kustomize(path):
    text = subprocess.run(["kubectl", "kustomize", str(ROOT / path)], check=True, capture_output=True, text=True).stdout
    return [d for d in yaml.safe_load_all(text) if d]


class Workspace(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        (self.tmp / "kubectl").write_text(KUBECTL)
        (self.tmp / "kubectl").chmod(0o755)
        self.log = self.tmp / "log"
        self.log.touch()
        kubeconfig = self.tmp / "kubeconfig"
        kubeconfig.touch()
        self.env = {"PATH": f"{self.tmp}:{os.environ['PATH']}", "LOG": str(self.log), "DIGEST": DIGEST,
                    "KUBECONFIG": str(kubeconfig), "HOME": str(self.tmp)}

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()]

    def build(self, **env):
        self.contract = self.tmp / "shop.app.yaml"
        self.contract.write_text(yaml.safe_dump(APP))
        return subprocess.run(["bash", str(ROOT / "infra/scripts/paas/build.sh"), str(self.contract),
                               self.env["KUBECONFIG"], str(ROOT)],
                              capture_output=True, text=True, env={**self.env, **env}, timeout=30)


class Build(Workspace):
    def test_builds_outside_the_project_and_keeps_the_digest(self):
        result = self.build(GHCR_PUSH_TOKEN="push-credential")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f"build succeeded: {DIGEST}", result.stdout)
        contract = yaml.safe_load(self.contract.read_text())
        self.assertEqual((contract["image"], contract["imagePullSecretName"]), (DIGEST, "registry-pull"))
        applied = [d for c in self.calls() if "apply" in c["args"] for d in yaml.safe_load_all(c["input"])]
        self.assertEqual([(d["kind"], d["metadata"]["namespace"]) for d in applied], [("Job", "platform-builds")])
        self.assertNotIn("push-credential", self.log.read_text())
        self.assertNotIn("project-acme", " ".join(" ".join(c["args"]) for c in self.calls()))

    def test_a_failure_names_the_step_and_shows_its_log(self):
        result = self.build(STATE="broken")
        self.assertEqual(result.returncode, 1)
        self.assertIn("build failed at step: build", result.stderr)
        self.assertIn("missing script", result.stdout + result.stderr)
        self.assertEqual(yaml.safe_load(self.contract.read_text())["image"], APP["image"])

    def test_a_build_that_is_too_long(self):
        result = self.build(STATE="late")
        self.assertEqual(result.returncode, 1)
        self.assertIn("more than 20 minutes", result.stderr)


class PullSecret(Workspace):
    def run_script(self, secret, **env):
        rendered = self.tmp / "rendered/apps/shop"
        rendered.mkdir(parents=True)
        (self.tmp / "rendered/namespace.yaml").write_text(yaml.safe_dump(
            {"kind": "Namespace", "metadata": {"name": "project-acme"}}))
        spec = {"imagePullSecrets": [{"name": secret}]} if secret else {}
        (rendered / "deployment.yaml").write_text(yaml.safe_dump({"kind": "Deployment", "metadata": {"name": "shop"},
                                                                 "spec": {"template": {"spec": spec}}}))
        script = ROOT / "infra/scripts/platform/registry_pull_secret.py"
        return subprocess.run([sys.executable, str(script), str(self.tmp / "rendered")],
                              capture_output=True, text=True, env={**self.env, **env})

    def test_given_to_the_projects_that_need_it(self):
        config = '{"auths":{"ghcr.io":{"auth":"cmVhZA=="}}}'
        result = self.run_script("registry-pull", PAAS_REGISTRY_PULL_CONFIG=config)
        self.assertEqual(result.returncode, 0, result.stderr)
        namespace, secret = self.calls()
        self.assertIn("namespace.yaml", " ".join(namespace["args"]))
        manifest = json.loads(secret["input"])
        self.assertEqual((manifest["metadata"], manifest["type"], manifest["stringData"]),
                         ({"name": "registry-pull", "namespace": "project-acme"}, "kubernetes.io/dockerconfigjson",
                          {".dockerconfigjson": config}))
        self.assertNotIn("cmVhZA", " ".join(secret["args"]))

    def test_not_given_to_the_others(self):
        self.assertEqual(self.run_script(None, PAAS_REGISTRY_PULL_CONFIG="{}").returncode, 0)
        self.assertEqual(self.calls(), [])

    def test_nothing_without_a_credential(self):
        self.assertEqual(self.run_script("registry-pull").returncode, 0)
        self.assertEqual(self.calls(), [])


class Credentials(unittest.TestCase):
    def test_the_control_plane_only_gets_what_it_uses(self):
        pods = {d["metadata"]["name"]: d["spec"]["template"]["spec"]["containers"][0]
                for d in kustomize("infra/k3s/projects/platform-dashboard") if d["kind"] == "Deployment"}
        def received(name):
            container = pods[name]
            whole = {e["secretRef"]["name"] for e in container.get("envFrom", []) if "secretRef" in e}
            keys = {e["valueFrom"]["secretKeyRef"]["key"] for e in container.get("env", [])
                    if "secretKeyRef" in e.get("valueFrom", {})}
            return whole, keys
        database = {"POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD"}
        self.assertEqual(received("paas-control-plane"), (set(), database | {"NEXTAUTH_SECRET"}))
        self.assertEqual(received("paas-control-plane-operations-worker"),
                         ({"paas-backup-storage"}, database | {"config.json"}))

    def test_the_push_credential_stays_with_the_builds(self):
        for env in ("dev", "staging"):
            catalog = yaml.safe_load((ROOT / f"infra/secrets/catalog.{env}.yaml").read_text())["secrets"]
            holders = {(s["namespace"], s["secretName"]) for s in catalog
                       if any("PUSH" in str(v) for v in (s.get("mappings") or {}).values())}
            self.assertEqual(holders, {("platform-builds", "registry-push")}, env)
            readers = {(s["namespace"], s["secretName"]) for s in catalog
                       if "PLATFORM_REGISTRY_PULL_CONFIG" in (s.get("mappings") or {}).values()}
            self.assertEqual(readers, {("platform-builds", "registry-pull"), ("platform-dashboard", "registry-pull")}, env)

    def test_the_worker_cannot_read_the_push_credential(self):
        for role in kustomize("infra/k3s/projects/platform-dashboard"):
            if role["kind"] not in ("ClusterRole", "Role"):
                continue
            for rule in role["rules"]:
                if "secrets" in rule.get("resources", []) and set(rule["verbs"]) & {"get", "list", "watch", "*"}:
                    self.assertTrue(rule.get("resourceNames"), role["metadata"]["name"])
                    self.assertFalse({"registry-push", "ghcr-push-secret"} & set(rule["resourceNames"]))


class Status(unittest.TestCase):
    def test_reads_the_builds_of_this_app_only(self):
        from paas_control_plane import app_build
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "shop.app.yaml"
            path.write_text(yaml.safe_dump(APP))
            with mock.patch.object(app_build, "find_app_contract", return_value=path), \
                    mock.patch.object(app_build, "run_kubectl_json", return_value={"items": []}) as kubectl:
                app_build.app_build_status_json(ROOT, "shop")
        args = kubectl.call_args[0][1]
        self.assertEqual(args[:2], ["-n", "platform-builds"])
        self.assertIn("app.kubernetes.io/name=shop,purpose=build,paas.build/namespace=project-acme", args)


if __name__ == "__main__":
    unittest.main()
