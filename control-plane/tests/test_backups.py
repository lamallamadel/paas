#!/usr/bin/env python3
"""Every database is saved every six hours, without giving projects the means to touch the backups."""
import datetime
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "control-plane/src"), str(ROOT / "infra/scripts/platform")]

import contract_guardrails  # noqa: E402
import service_secrets  # noqa: E402
from paas_control_plane import platform_readonly  # noqa: E402

STORAGE = {f"BACKUP_{key}": key.lower() for key in (
    "S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "AGE_RECIPIENT")}
PROJECT = {"name": "acme", "services": {"postgres": {"mode": "dedicated"}}}


def project_docs():
    with tempfile.TemporaryDirectory() as tmp:
        path, out = Path(tmp) / "acme.project.yaml", Path(tmp) / "out"
        path.write_text(yaml.safe_dump(PROJECT))
        script = ROOT / "infra/scripts/platform/render-project-bundle.py"
        subprocess.run([sys.executable, str(script), str(path), str(out)], check=True, capture_output=True)
        names = yaml.safe_load((out / "kustomization.yaml").read_text())["resources"]
        return [yaml.safe_load((out / name).read_text()) for name in names]


VOLUME = {"name": "data", "claimName": "api-data", "mountPath": "/data", "size": "1Gi", "accessModes": ["ReadWriteOnce"]}
APP = {"name": "api", "namespace": "project-acme", "image": "acme/api:1", "port": 80, "healthPath": "/"}


def app_docs(**changes):
    with tempfile.TemporaryDirectory() as tmp:
        path, out = Path(tmp) / "api.app.yaml", Path(tmp) / "out"
        path.write_text(yaml.safe_dump({**APP, **changes}))
        script = ROOT / "infra/scripts/platform/render-app-bundle.py"
        subprocess.run([sys.executable, str(script), str(path), str(out)], check=True, capture_output=True)
        names = yaml.safe_load((out / "kustomization.yaml").read_text())["resources"]
        return [doc for name in names for doc in yaml.safe_load_all((out / name).read_text())]


def platform_docs():
    out = subprocess.run(["kubectl", "kustomize", str(ROOT / "infra/k3s/projects/platform-shared")],
                         check=True, capture_output=True, text=True).stdout
    return list(yaml.safe_load_all(out))


class Manifests(unittest.TestCase):
    def test_each_server_is_saved_every_six_hours(self):
        for docs, name, host, secret in ((project_docs(), "project-acme", "acme-postgres", "acme-db-credentials"),
                                         (platform_docs(), "platform", "postgres", "postgres-secret")):
            job, = [d for d in docs if d["kind"] == "CronJob"]
            self.assertRegex(job["spec"]["schedule"], r"^\d+ [0-5]-23/6 \* \* \*$")
            self.assertEqual(job["spec"]["concurrencyPolicy"], "Forbid")
            # A finished pod is not a stopped application.
            self.assertEqual(job["spec"]["successfulJobsHistoryLimit"], 0)
            template = job["spec"]["jobTemplate"]["spec"]["template"]
            container, = template["spec"]["containers"]
            self.assertEqual({e["name"]: e["value"] for e in container["env"]}, {"BACKUP_NAME": name, "PGHOST": host})
            self.assertEqual(container["envFrom"], [{"secretRef": {"name": secret}},
                                                    {"secretRef": {"name": "paas-backup-storage", "optional": True}}])
            labels = template["metadata"]["labels"]
            for service in (d for d in docs if d["kind"] == "Service"):
                self.assertFalse(service["spec"]["selector"].items() <= labels.items(), service["metadata"]["name"])
            egress, = [d for d in docs if d["kind"] == "NetworkPolicy" and d["metadata"]["name"] == "allow-backup-egress"]
            selector = egress["spec"]["podSelector"]["matchLabels"]
            self.assertTrue(selector and selector.items() <= labels.items())
            for other in (d for d in docs if d["kind"] in ("Deployment", "StatefulSet")):
                self.assertFalse(selector.items() <= other["spec"]["template"]["metadata"]["labels"].items())

    def test_the_volumes_of_an_app_are_saved_every_six_hours(self):
        docs = app_docs(pvcMounts=[VOLUME, {**VOLUME, "name": "cache", "claimName": "api-cache", "backup": False}])
        job, = [d for d in docs if d["kind"] == "CronJob"]
        app, = [d for d in docs if d["kind"] == "Deployment"]
        self.assertRegex(job["spec"]["schedule"], r"^\d+ [0-5]-23/6 \* \* \*$")
        template = job["spec"]["jobTemplate"]["spec"]["template"]
        container, = template["spec"]["containers"]
        self.assertEqual(container["command"], ["paas-backup-files"])
        self.assertEqual(container["env"], [{"name": "BACKUP_NAME", "value": "project-acme.api"}])
        claims = [v["persistentVolumeClaim"]["claimName"] for v in template["spec"]["volumes"] if "persistentVolumeClaim" in v]
        self.assertEqual(claims, ["api-data"])
        self.assertIn("/volumes/api-data", [m["mountPath"] for m in container["volumeMounts"]])
        # SQLite needs the same user as the app to read a database that is in use.
        user = app["spec"]["template"]["spec"]["securityContext"]
        self.assertEqual({key: template["spec"]["securityContext"][key] for key in ("runAsUser", "fsGroup")},
                         {key: user[key] for key in ("runAsUser", "fsGroup")})
        labels = template["metadata"]["labels"]
        for service in (d for d in docs if d["kind"] == "Service"):
            self.assertFalse(service["spec"]["selector"].items() <= labels.items())
        egress, = [d for d in docs if d["kind"] == "NetworkPolicy" and "backup" in d["metadata"]["name"]]
        self.assertTrue(egress["spec"]["podSelector"]["matchLabels"].items() <= labels.items())

    def test_nothing_to_save(self):
        for changes in ({}, {"pvcMounts": [{**VOLUME, "backup": False}]}):
            self.assertFalse([d for d in app_docs(**changes) if d["kind"] == "CronJob"], changes)

    def test_a_long_name_stays_valid(self):
        job, = [d for d in app_docs(name="a" * 60, pvcMounts=[VOLUME]) if d["kind"] == "CronJob"]
        self.assertLessEqual(len(job["metadata"]["name"]), 52)

    def test_the_status_finds_every_backup(self):
        for docs in (project_docs(), platform_docs(), app_docs(pvcMounts=[VOLUME])):
            job, = [d for d in docs if d["kind"] == "CronJob"]
            self.assertEqual(job["metadata"]["labels"]["app.kubernetes.io/component"], "backup")

    def test_the_control_plane_may_manage_and_read_them(self):
        for role, verbs in (("clusterrole", {"get", "list"}), ("clusterrole-deployer", {"create", "patch"})):
            doc = yaml.safe_load((ROOT / f"infra/k3s/projects/platform-dashboard/{role}.yaml").read_text())
            granted = {v for rule in doc["rules"] if "cronjobs" in rule["resources"] for v in rule["verbs"]}
            self.assertLessEqual(verbs, granted, role)


class Storage(unittest.TestCase):
    def deploy(self, env, project=PROJECT, rendered=()):
        calls = []

        def run(args, input=None, **_options):
            calls.append((args, yaml.safe_load(input) if input else None))
            exists = args[1] == "create"
            return subprocess.CompletedProcess(args, int(exists), "", "(AlreadyExists)" if exists else "")

        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, env), \
                mock.patch.object(service_secrets.subprocess, "run", run):
            path = Path(tmp) / "acme.project.yaml"
            path.write_text(yaml.safe_dump(project))
            for i, doc in enumerate(rendered):
                Path(tmp, f"{i}.yaml").write_text(yaml.safe_dump(doc))
            self.assertEqual(service_secrets.main([str(path), tmp]), 0)
        return [(args, doc) for args, doc in calls if doc and doc["metadata"]["name"] == "paas-backup-storage"]

    def test_the_project_receives_the_current_settings(self):
        (args, doc), = self.deploy(STORAGE)
        self.assertEqual(args[1], "apply")  # New keys replace the old ones.
        self.assertEqual((doc["metadata"]["namespace"], doc["stringData"]), ("project-acme", STORAGE))
        self.assertFalse([value for value in STORAGE.values() if value in args])

    def test_a_project_with_only_volumes_receives_them_too(self):
        docs = app_docs(pvcMounts=[VOLUME])
        (args, doc), = self.deploy(STORAGE, {"name": "acme"}, docs)
        self.assertEqual((args[1], doc["stringData"]), ("apply", STORAGE))
        self.assertEqual(self.deploy(STORAGE, {"name": "acme"}, app_docs()), [])

    def test_nothing_is_sent_when_backups_are_not_configured(self):
        self.assertEqual(self.deploy({key: "" for key in STORAGE}), [])

    def test_apps_cannot_use_the_storage_key(self):
        app = {"name": "api", "namespace": "project-acme"}
        self.assertEqual(contract_guardrails.app_errors(app), [])
        secret = "paas-backup-storage"
        for extra in ({"secretName": secret}, {"extraVolumes": [{"name": "s", "secret": {"secretName": secret}}]},
                      {"env": [{"name": "K", "valueFrom": {"secretKeyRef": {"name": secret, "key": "k"}}}]},
                      {"attachedServices": [{"service": "s3", "params": {"secretName": secret}}]}):
            self.assertTrue(contract_guardrails.app_errors({**app, **extra}), extra)
            project = {"name": "acme", "apps": [{"name": "api", **extra}]}
            self.assertTrue(contract_guardrails.project_errors(project, ROOT), extra)


class Status(unittest.TestCase):
    def read(self, module, *cronjobs, error=None):
        pod = {"kind": "Pod", "metadata": {"name": "postgres-1", "namespace": "platform-shared",
                                            "labels": {"app.kubernetes.io/name": "postgres"}}, "spec": {"containers": [{}]},
               "status": {"phase": "Running", "containerStatuses": [{"ready": True}]}}

        def kubectl(_root, args, **_options):
            if args[1] == "cronjobs":
                return (None, error) if error else ({"items": list(cronjobs)}, None)
            return {"items": [pod] if args[1].startswith("pods") else []}, None

        with mock.patch.object(platform_readonly, "shared_kubectl_json", kubectl):
            return platform_readonly.platform_module_json(ROOT, module)

    def cronjob(self, *, created, success=None):
        at = lambda hours: (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
        return {"metadata": {"name": "acme-postgres-backup", "namespace": "project-acme", "creationTimestamp": at(created)},
                "status": {"lastSuccessfulTime": at(success)} if success is not None else {}}

    def test_an_old_or_missing_backup_is_a_problem(self):
        for job, state, status in ((self.cronjob(created=90, success=7), "ok", "ok"),
                                   (self.cronjob(created=90, success=9), "late", "warn"),
                                   (self.cronjob(created=9), "late", "warn"),
                                   (self.cronjob(created=2), "waiting", "ok")):
            result = self.read("backups", job)
            self.assertEqual((result["backups"][0]["state"], result["status"]), (state, status))
            self.assertEqual(result["backups"][0]["namespace"], "project-acme")

    def test_no_backup_at_all_is_a_problem(self):
        self.assertEqual(self.read("backups")["status"], "warn")

    def test_a_late_backup_does_not_accuse_the_database(self):
        result = self.read("database", self.cronjob(created=90, success=27))
        self.assertEqual(result["status"], "ok")
        self.assertNotIn("backups", result)

    def test_unknown_when_the_cluster_does_not_tell(self):
        result = self.read("backups", error="Forbidden")
        self.assertEqual((result["backups"], result["status"]), (None, "unknown"))
        self.assertIn("backups: Forbidden", result["warnings"])


if __name__ == "__main__":
    unittest.main()
