#!/usr/bin/env python3
"""A deployment succeeds when the app runs, and any of the last ones can be restored."""
import copy
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))
for name in ("DATABASE_URL", "PAAS_OPERATION_STORE_BACKEND", "PAAS_CONTRACT_STORE_BACKEND"):
    os.environ.pop(name, None)

from paas_control_plane import app_operations, app_revisions, operation_store, project_operations, rollout  # noqa: E402

DIGEST = "sha256:" + "a" * 64
NEW, OLD = "new", "old"


def pod(name, owner=NEW, *, ready=True, waiting=None, restarts=0, last=None, phase="Running", conditions=()):
    state = {"waiting": waiting} if waiting else {"running": {}}
    return {
        "kind": "Pod",
        "metadata": {"name": name, "ownerReferences": [{"uid": owner}]},
        "status": {"phase": phase, "conditions": list(conditions), "containerStatuses": [{
            "name": "api", "ready": ready, "restartCount": restarts, "state": state,
            "lastState": {"terminated": last} if last else {}, "imageID": f"ghcr.io/acme/api@{DIGEST}"}]},
    }


def deployment(*, ready=True, conditions=(), observed=2):
    count = 1 if ready else 0
    return {
        "kind": "Deployment",
        "metadata": {"name": "api", "uid": "dep", "generation": 2,
                     "annotations": {"deployment.kubernetes.io/revision": "2"}},
        "spec": {"replicas": 1},
        "status": {"observedGeneration": observed, "replicas": 1, "updatedReplicas": 1,
                   "availableReplicas": count, "conditions": list(conditions)},
    }


def replica_set(uid, revision):
    return {"kind": "ReplicaSet", "metadata": {"name": uid, "uid": uid, "ownerReferences": [{"uid": "dep"}],
                                               "annotations": {"deployment.kubernetes.io/revision": revision}}}


def stateful_set(*, ready=True):
    return {"kind": "StatefulSet", "metadata": {"name": "acme-postgres", "uid": "sts", "generation": 1},
            "spec": {"replicas": 1},
            "status": {"observedGeneration": 1, "replicas": 1, "readyReplicas": 1 if ready else 0,
                       "currentRevision": "r1", "updateRevision": "r1"}}


SETS = [replica_set(OLD, "1"), replica_set(NEW, "2")]
HEALTHY = [deployment(), *SETS, pod("api-1")]
BACKOFF = {"reason": "ImagePullBackOff", "message": 'Back-off pulling image "ghcr.io/acme/api:nope"'}


class Clock:
    def __init__(self):
        self.now = 0.0

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


class Cluster(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.patch(rollout, "time", self.clock)
        self.states = []

    def patch(self, target, name, value):
        patcher = mock.patch.object(target, name, value)
        patcher.start()
        self.addCleanup(patcher.stop)

    def read(self, _root, _args, **_options):
        """The last state stays."""
        items = self.states.pop(0) if len(self.states) > 1 else self.states[0]
        return (None, items) if isinstance(items, str) else ({"items": copy.deepcopy(items)}, None)


class Rollout(Cluster):
    def wait(self, *states, workloads=(("Deployment", "api"),)):
        self.states = list(states)
        self.patch(rollout, "try_kubectl_json", self.read)
        return rollout.wait_for_rollout(ROOT, "project-acme", list(workloads), timeout=180)

    def failure(self, *states, **options):
        result = self.wait(*states, **options)
        self.assertIsNotNone(result.failure)
        return result.failure

    def test_waits_until_the_new_pod_is_ready(self):
        starting = [deployment(ready=False), *SETS, pod("api-1", ready=False)]
        result = self.wait(starting, starting, HEALTHY)
        self.assertIsNone(result.failure)
        self.assertEqual(self.clock.now, 2 * rollout.POLL_SECONDS)
        self.assertEqual(result.images, {"api": {"api": f"ghcr.io/acme/api@{DIGEST}"}})

    def test_does_not_trust_the_state_of_the_previous_version(self):
        self.assertIsNotNone(self.failure([deployment(observed=1), *SETS, pod("api-1")]))

    def test_missing_image_fails_early_and_is_named(self):
        failure = self.failure([deployment(ready=False), *SETS, pod("api-2", ready=False, waiting=BACKOFF)])
        self.assertEqual((failure["reason"], failure["workload"]), ("image", "api"))
        self.assertIn("api:nope", failure["detail"])
        self.assertLess(self.clock.now, 60)

    def test_a_registry_error_that_goes_away_is_not_a_failure(self):
        broken = [deployment(ready=False), *SETS, pod("api-2", ready=False, waiting=BACKOFF)]
        self.assertIsNone(self.wait(broken, HEALTHY).failure)

    def test_ignores_the_broken_pods_of_the_previous_version(self):
        old = pod("api-0", OLD, ready=False, waiting=BACKOFF)
        starting = [deployment(ready=False), *SETS, old, pod("api-1", ready=False)]
        self.assertIsNone(self.wait(*[starting] * 20, HEALTHY).failure)

    def test_crash_loop_gives_the_exit_code(self):
        crashed = pod("api-2", ready=False, restarts=3, waiting={"reason": "CrashLoopBackOff"},
                      last={"exitCode": 137, "reason": "OOMKilled"})
        states = [[deployment(ready=False), *SETS, pod("api-2", ready=False)], [deployment(ready=False), *SETS, crashed]]
        failure = self.failure(*states)
        self.assertEqual((failure["reason"], failure["exitCode"], failure["detail"]), ("crash", 137, "OOMKilled"))
        self.assertLess(self.clock.now, 60)

    def test_app_that_never_answers_fails_at_the_end(self):
        failure = self.failure([deployment(ready=False), *SETS, pod("api-2", ready=False)])
        self.assertEqual(failure["reason"], "probe")
        self.assertGreaterEqual(self.clock.now, 180)

    def test_pods_refused_by_the_cluster(self):
        refused = {"type": "ReplicaFailure", "status": "True", "message": "exceeded quota: acme-quota"}
        failure = self.failure([deployment(ready=False, conditions=[refused]), *SETS])
        self.assertEqual((failure["reason"], failure["detail"]), ("refused", "exceeded quota: acme-quota"))

    def test_no_room_on_the_servers(self):
        full = {"type": "PodScheduled", "status": "False", "reason": "Unschedulable", "message": "Insufficient memory"}
        failure = self.failure([deployment(ready=False), *SETS, pod("api-2", ready=False, phase="Pending", conditions=[full])])
        self.assertEqual((failure["reason"], failure["detail"]), ("capacity", "Insufficient memory"))

    def test_app_may_crash_while_its_database_starts(self):
        workloads = (("Deployment", "api"), ("StatefulSet", "acme-postgres"))
        crashing = pod("api-2", ready=False, restarts=5, waiting={"reason": "CrashLoopBackOff"}, last={"exitCode": 1})
        waiting = [stateful_set(ready=False), deployment(ready=False), *SETS, crashing]
        started = [stateful_set(), deployment(ready=False), *SETS, crashing]
        self.assertIsNone(self.wait(*[waiting] * 10, started, started, [stateful_set(), *HEALTHY], workloads=workloads).failure)

    def test_cluster_that_stops_answering_is_not_a_success(self):
        self.assertEqual(self.failure("connection refused")["reason"], "cluster")
        self.assertIsNone(self.wait("connection refused", HEALTHY).failure)

    def test_pins_the_image_that_really_runs(self):
        running = f"ghcr.io/acme/api@{DIGEST}"
        self.assertEqual(rollout.pinned_image("ghcr.io/acme/api:1.0", running), f"ghcr.io/acme/api:1.0@{DIGEST}")
        self.assertEqual(rollout.pinned_image(f"x@{DIGEST}", running), f"x@{DIGEST}")
        # Imported into the node without a registry: nothing to pin.
        self.assertEqual(rollout.pinned_image("api:1", DIGEST), "api:1")
        self.assertEqual(rollout.pinned_image("api:1", None), "api:1")


class Deployments(Cluster):
    """Runs the real renderers and validators on a temporary repository."""

    REF = "infra/platform-contract/examples/api.app.yaml"

    def setUp(self):
        super().setUp()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        contracts = self.root / "infra" / "platform-contract"
        (contracts / "examples").mkdir(parents=True)
        for item in (ROOT / "infra" / "platform-contract").iterdir():
            if item.name != "examples":
                (contracts / item.name).symlink_to(item)
        # The renderers look for the contracts next to themselves.
        shutil.copytree(ROOT / "infra" / "scripts" / "platform", self.root / "infra" / "scripts" / "platform")
        self.contract = self.root / self.REF
        self.save(image="ghcr.io/acme/api:1")
        (contracts / "examples" / "acme.project.yaml").write_text(yaml.safe_dump(
            {"name": "acme", "scope": "project", "apps": [{"ref": self.REF}]}))
        self.states = [HEALTHY]
        self.applied = []
        self.patch(rollout, "try_kubectl_json", self.read)
        for module in (app_operations, project_operations):
            self.patch(module, "run_kubectl", self.kubectl)

    def save(self, **changes):
        doc = {"name": "api", "namespace": "project-acme", "image": "", "port": 80, "healthPath": "/",
               "configMapName": "api-config", "configMapData": {"MODE": "a"}}
        self.contract.write_text(yaml.safe_dump({**doc, **changes}))

    def kubectl(self, _root, args, **_options):
        if args[0] == "kustomize":
            out = []
            def collect(folder):
                for name in yaml.safe_load((folder / "kustomization.yaml").read_text())["resources"]:
                    path = folder / name
                    collect(path) if path.is_dir() else out.append(path.read_text())
            collect(Path(args[1]))
            self.rendered = "\n---\n".join(out)
            return 0, self.rendered, ""
        if args[0] == "apply":
            self.applied.append([d for d in yaml.safe_load_all(self.rendered) if d])
        return 0, " ".join(args[:3]), ""

    def deploy(self, **options):
        return app_operations.deploy_app_json(self.root, "api", **options)

    def images(self):
        return [d["spec"]["template"]["spec"]["containers"][0]["image"]
                for docs in self.applied for d in docs if d["kind"] == "Deployment"]

    def revisions(self):
        return app_revisions.list_revisions_json(self.root, "api")["revisions"]

    def test_deployment_is_recorded_with_its_author_and_image(self):
        self.assertTrue(self.deploy(actor="Adel")["success"])
        revision, = self.revisions()
        self.assertEqual((revision["revision"], revision["actor"], revision["image"]),
                         (1, "Adel", f"ghcr.io/acme/api:1@{DIGEST}"))
        self.assertNotIn("yamlText", revision)

    def test_failed_deployment_gives_its_cause_and_is_not_recorded(self):
        self.states = [[deployment(ready=False), *SETS, pod("api-2", ready=False, waiting=BACKOFF)]]
        result = self.deploy()
        self.assertFalse(result["success"])
        self.assertEqual(result["failure"]["reason"], "image")
        self.assertIn("api:nope", result["error"])
        self.assertEqual(self.revisions(), [])

    def test_same_deployment_twice_is_one_revision(self):
        self.deploy()
        self.deploy()
        self.assertEqual(len(self.revisions()), 1)

    def test_only_the_last_revisions_are_kept(self):
        with mock.patch.object(app_revisions, "KEEP", 2):
            for tag in "123":
                self.save(image=f"ghcr.io/acme/api:{tag}")
                self.deploy()
        self.assertEqual([r["revision"] for r in self.revisions()], [3, 2])

    def test_rollback_restores_image_and_settings(self):
        self.deploy()
        self.save(image="ghcr.io/acme/api:2", configMapData={"MODE": "b"})
        self.deploy()
        result = app_operations.rollback_app_json(self.root, "api", 1, actor="Adel")
        self.assertTrue(result["success"], result)
        self.assertEqual(self.images()[-1], f"ghcr.io/acme/api:1@{DIGEST}")
        config = next(d for d in self.applied[-1] if d["kind"] == "ConfigMap")
        self.assertEqual(config["data"], {"MODE": "a"})
        self.assertEqual(yaml.safe_load(self.contract.read_text())["image"], f"ghcr.io/acme/api:1@{DIGEST}")
        self.assertEqual((self.revisions()[0]["revision"], self.revisions()[0]["restoredFrom"]), (3, 1))

    def test_rollback_to_an_unknown_or_refused_revision_changes_nothing(self):
        self.deploy()
        before = self.contract.read_text()
        self.assertFalse(app_operations.rollback_app_json(self.root, "api", 9)["success"])
        with mock.patch.object(app_operations, "_validate_app", lambda *_: (1, "", "refused")):
            self.assertFalse(app_operations.rollback_app_json(self.root, "api", 1)["success"])
        self.assertEqual((self.contract.read_text(), len(self.applied)), (before, 1))

    def test_project_deployment_waits_and_records_its_apps(self):
        result = project_operations.deploy_project_json(self.root, "acme", actor="Adel")
        self.assertTrue(result["success"], result)
        self.assertEqual([r["actor"] for r in self.revisions()], ["Adel"])
        self.states = [[deployment(ready=False), *SETS, pod("api-2", ready=False, waiting=BACKOFF)]]
        self.assertFalse(project_operations.deploy_project_json(self.root, "acme")["success"])

    def test_deleting_an_app_forgets_its_revisions(self):
        self.deploy()
        self.assertTrue(app_operations.delete_app_json(self.root, "api", purge=True)["success"])
        self.assertEqual(self.revisions(), [])

    def test_operation_passes_the_actor_and_the_revision(self):
        self.deploy()
        self.save(image="ghcr.io/acme/api:2")
        self.deploy()
        created = operation_store.create_operation_json(
            self.root, {"type": "app.rollback", "target": {"name": "api"}, "params": {"revision": 1}},
            {"sub": "u1", "name": "Adel"})
        done = operation_store.run_operation_json(self.root, created["operationId"])
        self.assertEqual(done["status"], "succeeded", done)
        self.assertEqual(self.revisions()[0]["actor"], "Adel")


class Restarts(unittest.TestCase):
    def test_changed_settings_restart_the_pods(self):
        script = ROOT / "infra/scripts/platform/render-app-deployment.py"
        app = {"name": "api", "namespace": "project-acme", "image": "api:1", "port": 80, "healthPath": "/",
               "configMapName": "api-config"}

        def template(data):
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "api.app.yaml"
                path.write_text(yaml.safe_dump({**app, "configMapData": data}))
                out = subprocess.run([sys.executable, str(script), str(path)], check=True, capture_output=True, text=True)
            return json.dumps(yaml.safe_load(out.stdout)["spec"]["template"], sort_keys=True)

        self.assertNotEqual(template({"MODE": "a"}), template({"MODE": "b"}))
        self.assertEqual(template({"A": "1", "B": "2"}), template({"B": "2", "A": "1"}))


if __name__ == "__main__":
    unittest.main()
