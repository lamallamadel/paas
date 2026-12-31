#!/usr/bin/env python3
"""The volumes of a lost server are replaced by empty ones, and nothing else is touched."""
import copy
import importlib.util
import io
import unittest
from contextlib import redirect_stdout
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "backup" / "replace-lost-volumes.py"


def load():
    spec = importlib.util.spec_from_file_location("lost", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def volume(name, node, claim):
    return {"kind": "PersistentVolume", "metadata": {"name": name}, "spec": {
        "persistentVolumeReclaimPolicy": "Delete", "claimRef": {"namespace": "project-acme", "name": claim},
        "nodeAffinity": {"required": {"nodeSelectorTerms": [{"matchExpressions": [
            {"key": "kubernetes.io/hostname", "operator": "In", "values": [node]}]}]}}}}


def claim(name, pv):
    return {"kind": "PersistentVolumeClaim", "metadata": {
        "name": name, "namespace": "project-acme", "uid": "u", "resourceVersion": "4", "labels": {"app": name},
        "finalizers": ["kubernetes.io/pvc-protection"],
        "annotations": {"volume.kubernetes.io/selected-node": "server-1", "pv.kubernetes.io/bind-completed": "yes", "kept": "x"}},
        "spec": {"volumeName": pv, "accessModes": ["ReadWriteOnce"], "resources": {"requests": {"storage": "1Gi"}}},
        "status": {"phase": "Bound"}}


def workload(kind, name, replicas, claims=(), templates=()):
    return {"kind": kind, "metadata": {"name": name, "namespace": "project-acme"}, "spec": {
        "replicas": replicas, "volumeClaimTemplates": [{"metadata": {"name": t}} for t in templates],
        "template": {"spec": {"volumes": [{"name": c, "persistentVolumeClaim": {"claimName": c}} for c in claims]}}}}


class Cluster:
    """Answers like kubectl, and keeps the order of the changes."""

    def __init__(self, stop_at=None):
        self.stop_at, self.log = stop_at, []
        self.items = [volume("pv-db", "server-1", "data-acme-postgres-0"), volume("pv-files", "server-1", "api-data"),
                      volume("pv-other", "worker-1", "web-data"),
                      claim("data-acme-postgres-0", "pv-db"), claim("api-data", "pv-files"), claim("web-data", "pv-other"),
                      workload("StatefulSet", "acme-postgres", 1, templates=["data"]), workload("Deployment", "api", 2, ["api-data"]),
                      workload("Deployment", "web", 1, ["web-data"])]

    def find(self, kind, name):
        return next((i for i in self.items if (i["kind"].lower(), i["metadata"]["name"]) == (kind.lower(), name)), None)

    def read(self, kinds):
        wanted = {k.lower() for k in kinds}
        return copy.deepcopy([i for i in self.items if i["kind"].lower() in wanted])

    def change(self, verb, kind, name, namespace=None, body=None):
        self.log.append((verb, kind, name))
        if self.stop_at == len(self.log):
            raise KeyboardInterrupt
        item = self.find(kind, name)
        if verb == "delete":
            self.items = [i for i in self.items if i is not item]
        elif verb == "create":
            assert item is None, name
            self.items.append(copy.deepcopy(body))
        else:
            for part, values in body.items():
                for key, value in values.items():
                    if key == "annotations":
                        held = item[part].setdefault(key, {})
                        held.update(value)
                        item[part][key] = {k: v for k, v in held.items() if v is not None}
                    else:
                        item[part][key] = value

    def wait_stopped(self, namespace, claims):
        for item in self.items:
            names = {v["persistentVolumeClaim"]["claimName"] for v in item["spec"].get("template", {}).get("spec", {}).get("volumes", [])}
            assert not (names & claims and item["spec"]["replicas"]), "a claim was deleted while an app used it"


class ReplaceLostVolumes(unittest.TestCase):
    def run_tool(self, cluster, *args):
        out = io.StringIO()
        with redirect_stdout(out):
            code = load().main(list(args), cluster)
        return code, out.getvalue()

    def check_replaced(self, cluster):
        for name, claim_name in (("pv-db", "data-acme-postgres-0"), ("pv-files", "api-data")):
            self.assertIsNone(cluster.find("PersistentVolume", name))
            new = cluster.find("PersistentVolumeClaim", claim_name)
            self.assertNotIn("volumeName", new["spec"])
            self.assertEqual(new["metadata"], {"name": claim_name, "namespace": "project-acme",
                                               "labels": {"app": claim_name}, "annotations": {"kept": "x"}})
            self.assertEqual(new["spec"]["resources"]["requests"]["storage"], "1Gi")
        self.assertEqual([cluster.find(*w)["spec"]["replicas"] for w in
                          (("StatefulSet", "acme-postgres"), ("Deployment", "api"), ("Deployment", "web"))], [1, 2, 1])

    def test_without_confirmation_nothing_changes(self):
        cluster = Cluster()
        code, out = self.run_tool(cluster, "server-1")
        self.assertEqual((code, cluster.log), (1, []))
        for word in ("api-data", "data-acme-postgres-0", "Deployment api", "StatefulSet acme-postgres", "--confirm server-1"):
            self.assertIn(word, out)
        self.assertNotIn("web", out)
        self.assertEqual(self.run_tool(cluster, "server-1", "--confirm", "worker-1")[0], 2)
        self.assertEqual(cluster.log, [])

    def test_the_volumes_of_the_lost_server_are_replaced(self):
        cluster = Cluster()
        self.assertEqual(self.run_tool(cluster, "server-1", "--confirm", "server-1")[0], 0)
        self.check_replaced(cluster)
        self.assertFalse([entry for entry in cluster.log if entry[2] in ("web", "web-data", "pv-other")])

    def test_files_are_never_erased(self):
        cluster = Cluster()
        self.run_tool(cluster, "server-1", "--confirm", "server-1")
        for name, claim_name in (("pv-db", "data-acme-postgres-0"), ("pv-files", "api-data")):
            self.assertLess(cluster.log.index(("patch", "PersistentVolume", name)),
                            cluster.log.index(("delete", "PersistentVolumeClaim", claim_name)))

    def test_it_can_be_stopped_anywhere_and_run_again(self):
        steps = Cluster()
        self.run_tool(steps, "server-1", "--confirm", "server-1")
        for stop in range(1, len(steps.log) + 1):
            with self.subTest(stop=stop):
                cluster = Cluster(stop_at=stop)
                with self.assertRaises(KeyboardInterrupt):
                    self.run_tool(cluster, "server-1", "--confirm", "server-1")
                cluster.stop_at = None
                self.assertEqual(self.run_tool(cluster, "server-1", "--confirm", "server-1")[0], 0)
                self.check_replaced(cluster)

    def test_a_server_without_volume(self):
        cluster = Cluster()
        code, out = self.run_tool(cluster, "worker-9", "--confirm", "worker-9")
        self.assertEqual((code, cluster.log), (0, []))
        self.assertIn("No volume", out)


if __name__ == "__main__":
    unittest.main()
