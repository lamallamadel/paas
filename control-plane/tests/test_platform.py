#!/usr/bin/env python3
"""Status and restart of the platform components."""
import datetime
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "control-plane" / "src"))

from paas_control_plane import platform_actions, platform_readonly  # noqa: E402


def pod(name, ready=True, waiting=None, phase="Running", namespace="platform-shared", **metadata):
    state = {"waiting": {"reason": waiting}} if waiting else {"running": {}}
    return {
        "kind": "Pod",
        "metadata": {"name": name, "namespace": namespace,
                     "labels": {"app.kubernetes.io/name": name.rpartition("-")[0]}, **metadata},
        "spec": {"nodeName": "worker-1", "containers": [{"name": "main"}]},
        "status": {
            "phase": phase,
            "containerStatuses": [{"name": "main", "ready": ready, "restartCount": 7, "state": state}],
        },
    }


class Status(unittest.TestCase):
    def module(self, name, pods=(), ingresses=(), error=None):
        asked = self.asked = []

        def kubectl(_root, args, **_options):
            if error:
                return None, error
            asked.append(args[1])
            if args[1].startswith("pods"):
                namespace = args[args.index("-n") + 1] if "-n" in args else None
                items = [item for item in pods if namespace in (None, item["metadata"]["namespace"])]
                return {"items": items}, None
            if args[1] == "cronjobs":
                now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                return {"items": [{"metadata": {"name": "backup", "creationTimestamp": now}}]}, None
            return {"items": list(ingresses) if args[1] == "ingress" else []}, None

        with mock.patch.object(platform_readonly, "shared_kubectl_json", kubectl):
            return platform_readonly.platform_module_json(ROOT, name)

    def test_ready_pod_is_ok(self):
        result = self.module("database", [pod("postgres-1")])
        self.assertEqual(result["status"], "ok")
        self.assertEqual(
            {key: result["pods"][0][key] for key in ("readyContainers", "totalContainers", "restartCount")},
            {"readyContainers": 1, "totalContainers": 1, "restartCount": 7},
        )

    def test_a_component_is_read_in_one_question(self):
        # Each question starts a kubectl, and the home page shows every component at once.
        for name, questions in (("database", 1), ("auth", 1), ("messaging", 1), ("observability", 1), ("cache", 2)):
            with self.subTest(module=name):
                self.module(name, [pod("postgres-1")])
                self.assertEqual(len(self.asked), questions, self.asked)

    def test_a_component_does_not_show_the_pods_of_its_neighbours(self):
        result = self.module("database", [pod("postgres-1"), pod("redis-1", ready=False)])
        self.assertEqual([item["name"] for item in result["pods"]], ["postgres-1"])
        self.assertEqual(result["status"], "ok")

    def test_crash_loop_is_an_error_although_the_phase_is_running(self):
        result = self.module("database", [pod("postgres-1", ready=False, waiting="CrashLoopBackOff")])
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["pods"][0]["waitingReason"], "CrashLoopBackOff")

    def test_one_ready_pod_out_of_two_is_degraded(self):
        result = self.module("cache", [pod("redis-1"), pod("redis-2", ready=False)])
        self.assertEqual(result["status"], "warn")

    def test_finished_and_leaving_pods_are_ignored(self):
        pods = [
            pod("postgres-1"),
            pod("postgres-0", ready=False, phase="Succeeded"),
            pod("postgres-2", ready=False, deletionTimestamp="2026-12-26T10:00:00Z"),
        ]
        self.assertEqual(self.module("database", pods)["status"], "ok")

    def test_missing_component_is_an_error(self):
        self.assertEqual(self.module("cache")["status"], "error")

    def test_status_is_unknown_when_the_cluster_does_not_answer(self):
        for name in ("database", "cache", "auth", "messaging", "edge", "observability", "backups"):
            with self.subTest(module=name):
                result = self.module(name, error="connection refused")
                self.assertEqual(result["status"], "unknown")
                self.assertTrue(result["warnings"])

    def test_login_and_messaging_are_watched(self):
        for name in ("auth", "messaging"):
            component = "event-bus" if name == "messaging" else name
            with self.subTest(module=name):
                self.assertEqual(self.module(name, [pod(f"{component}-1")])["component"], component)
                self.assertEqual(self.module(name, [pod(f"{component}-1", ready=False)])["status"], "error")

    def test_edge_depends_on_the_ingress_controller(self):
        traefik = pod("traefik-1", namespace="kube-system")
        self.assertEqual(self.module("edge", [traefik])["status"], "ok")
        broken = pod("traefik-1", ready=False, waiting="CrashLoopBackOff", namespace="kube-system")
        self.assertEqual(self.module("edge", [broken])["status"], "error")

    def test_observability_ignores_apps_with_a_similar_name(self):
        pods = [
            pod("loki-1", namespace="platform-observability"),
            pod("monitoring-api-1", ready=False, waiting="CrashLoopBackOff", namespace="project-acme"),
        ]
        result = self.module("observability", pods)
        self.assertEqual([item["name"] for item in result["pods"]], ["loki-1"])
        self.assertEqual(result["status"], "ok")

    def test_one_broken_observability_tool_is_not_hidden_by_the_others(self):
        pods = [
            pod("loki-1", namespace="platform-observability"),
            pod("grafana-1", ready=False, namespace="platform-observability"),
        ]
        self.assertEqual(self.module("observability", pods)["status"], "warn")


class Restart(unittest.TestCase):
    def restart(self, namespace, strategy="RollingUpdate", volume=False, rollout=0):
        calls = []
        volumes = [{"name": "data", "persistentVolumeClaim": {"claimName": "data"}}] if volume else []
        deployment = {"spec": {"strategy": {"type": strategy}, "template": {"spec": {"volumes": volumes}}}}

        def kubectl(_root, args, **_options):
            calls.append(args)
            return (rollout, "", "timed out") if "status" in args else (0, "{}", "")

        with mock.patch.object(platform_actions, "run_kubectl", kubectl), mock.patch.object(
            platform_actions, "try_kubectl_json", lambda *_a, **_k: (deployment, None), create=True
        ):
            try:
                return platform_actions.platform_restart_json(ROOT, "postgres", namespace=namespace), calls
            except (ValueError, RuntimeError) as exc:
                return exc, calls

    def test_restarts_in_the_namespace_and_waits(self):
        result, calls = self.restart("platform-shared")
        self.assertEqual(result["status"], "ok")
        self.assertEqual([call[1] for call in calls], ["restart", "status"])
        for call in calls:
            self.assertEqual(call[call.index("-n") + 1], "platform-shared")

    def test_refuses_other_namespaces(self):
        for namespace in (None, "default", "project-acme", "kube-system"):
            with self.subTest(namespace=namespace):
                result, calls = self.restart(namespace)
                self.assertIsInstance(result, ValueError)
                self.assertEqual(calls, [])

    def test_never_runs_two_pods_on_the_same_data(self):
        result, calls = self.restart("platform-shared", volume=True)
        self.assertIsInstance(result, RuntimeError)
        self.assertEqual(calls, [])
        result, _ = self.restart("platform-shared", strategy="Recreate", volume=True)
        self.assertEqual(result["status"], "ok")

    def test_reports_a_restart_that_does_not_finish(self):
        result, _ = self.restart("platform-shared", rollout=1)
        self.assertIsInstance(result, RuntimeError)

    def test_platform_manifests_stop_the_old_pod_first(self):
        import yaml

        for path in sorted((ROOT / "infra/k3s/projects").glob("platform-*/*/deployment.yaml")):
            spec = yaml.safe_load(path.read_text())["spec"]
            if any("persistentVolumeClaim" in v for v in spec["template"]["spec"].get("volumes") or []):
                with self.subTest(manifest=str(path.relative_to(ROOT))):
                    self.assertEqual((spec.get("strategy") or {}).get("type"), "Recreate")

    def test_the_control_plane_may_read_the_consumption_of_the_pods(self):
        import yaml

        role = yaml.safe_load((ROOT / "infra/k3s/projects/platform-dashboard/clusterrole.yaml").read_text())
        rules = [r for r in role["rules"] if "metrics.k8s.io" in r["apiGroups"]]
        # Reading only: "kubectl top" needs nothing more.
        self.assertEqual([(r["resources"], sorted(r["verbs"])) for r in rules], [(["pods"], ["get", "list"])])


if __name__ == "__main__":
    unittest.main()
