#!/usr/bin/env python3
"""The login of the platform: lockout, second factor, accounts kept, public addresses.

The second factor itself is tried in a real browser by dashboard/e2e/auth.spec.ts.
"""
import json
import subprocess
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
AUTH = ROOT / "infra/k3s/projects/platform-shared/auth"


def realm_files():
    return {name: json.loads(text) for name, text in
            yaml.safe_load((AUTH / "realm-paas-configmap.yaml").read_text())["data"].items()}


def script():
    job = yaml.safe_load((AUTH / "job-provision-realm.yaml").read_text())
    return job["spec"]["template"]["spec"]["containers"][0]["command"][-1]


class LoginSecurity(unittest.TestCase):
    def test_repeated_attempts_lock_the_account_for_a_while(self):
        realm = realm_files()["realm-paas.json"]
        self.assertTrue(realm["bruteForceProtected"])
        self.assertFalse(realm["permanentLockout"], "anyone could close the account of an administrator for good")
        self.assertLessEqual(realm["failureFactor"], 10)
        self.assertLessEqual(realm["maxFailureWaitSeconds"], 900)

    def test_logins_and_changes_are_recorded(self):
        realm = realm_files()["realm-paas.json"]
        self.assertTrue(realm["eventsEnabled"] and realm["adminEventsEnabled"])
        self.assertGreaterEqual(realm["eventsExpiration"], 90 * 86400)
        self.assertLessEqual({"LOGIN", "LOGIN_ERROR", "REMOVE_CREDENTIAL"}, set(realm["enabledEventTypes"]))

    def test_deploying_again_keeps_the_second_factor_of_the_accounts(self):
        # OVERWRITE deletes an account, then creates it again without its second factor.
        files = realm_files()
        self.assertNotIn("clients", files["realm-paas.json"])
        self.assertEqual(set(files["clients-paas.json"]), {"clients"})
        imports = [line for line in script().splitlines() if "ifResourceExists=" in line]
        self.assertEqual(len(imports), 2)
        for line in imports:
            self.assertIn("OVERWRITE" if "clients" in line else "SKIP", line)

    def test_administrators_need_a_second_factor(self):
        self.assertIn("platform-admin", script())
        self.assertIn("browserFlow=", script())

    def test_the_pages_reach_the_image(self):
        # The image is built from themes/: a page changed only in generated-themes/ is lost.
        source, generated = (ROOT / f"infra/platform-auth/{name}/platform-default/login" for name in ("themes", "generated-themes"))
        pages = {path.name: path.read_text() for path in source.glob("*.ftl")}
        self.assertEqual(pages, {path.name: path.read_text() for path in generated.glob("*.ftl")})
        self.assertLessEqual({"login.ftl", "login-otp.ftl", "login-config-totp.ftl"}, set(pages))

    def test_the_cluster_trial_uses_the_image_of_the_branch(self):
        rendered = subprocess.run(["kubectl", "kustomize", str(ROOT / "infra/k3s/environments/dev/platform-shared")],
                                  check=True, capture_output=True, text=True).stdout
        self.assertIn("image: ghcr.io/lamallamadel/paas-keycloak:dev", rendered)
        self.assertIn('"ghcr.io/lamallamadel/paas-keycloak:dev"', (ROOT / ".github/dev-cluster-images.hcl").read_text())

    def test_script_is_valid(self):
        subprocess.run(["bash", "-n"], input=script(), text=True, check=True)

    def test_the_administration_of_keycloak_is_not_public(self):
        for environment in ("dev", "staging"):
            rendered = subprocess.run(
                ["kubectl", "kustomize", str(ROOT / f"infra/k3s/environments/{environment}/platform-shared")],
                check=True, capture_output=True, text=True).stdout
            ingress = next(d for d in yaml.safe_load_all(rendered) if d["kind"] == "Ingress" and d["metadata"]["name"] == "auth")
            paths = {p["path"] for rule in ingress["spec"]["rules"] for p in rule["http"]["paths"]}
            self.assertEqual(paths, {"/realms/", "/resources/"})


if __name__ == "__main__":
    unittest.main()
