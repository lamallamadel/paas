#!/usr/bin/env python3
"""No command may reach a cluster that nobody chose.

The first platform ran on servers whose addresses now belong to other people, and
kubeconfig files pointing at them can remain on workstations. Every script therefore
needs an explicit cluster. Offline: kubectl, ssh and the like are replaced by stubs.
"""
import os
import re
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "control-plane/src"))

APP = "infra/platform-contract/examples/project-pilot.app.yaml"
PROJECT = "infra/platform-contract/examples/project-pilot.project.yaml"
ARGUMENTS = {
    "infra/scripts/deploy/apply-project.sh": [["project-pilot"]],
    "infra/scripts/deploy/refresh-project.sh": [["project-pilot"]],
    "infra/scripts/deploy/validate-project.sh": [["project-pilot"]],
    "infra/scripts/backup/postgres-restore.sh": [["/dev/null"]],
    "infra/scripts/backup/object-storage-restore.sh": [["/tmp"]],
    "infra/scripts/secrets/sync-infisical-secret.sh": [["project-pilot", "example", "KEY=NAME"]],
    "infra/scripts/secrets/apply-project-keycloak-realm.sh": [[PROJECT]],
    "infra/scripts/paas/build.sh": [["{git_app}"]],
    "infra/scripts/paas/paas.sh": [
        ["ps"], ["status", APP], ["doctor", APP], ["events", APP], ["logs", APP], ["restart", APP],
        ["deploy", APP], ["project", "list"], ["project", "status", PROJECT],
        ["project", "doctor", PROJECT], ["project", "deploy", PROJECT],
        ["status", APP, "--output", "json"], ["doctor", APP, "--output", "json"],
        ["restart", APP, "--output", "json"], ["deploy", APP, "--output", "json"],
    ],
}
STUB = """#!/bin/bash
target="${KUBECONFIG:-}"; previous=""
for arg in "$@"; do
  [[ "$previous" == --kubeconfig ]] && target="$arg"
  previous="$arg"
done
[[ "$(basename "$0")" == kubectl && "$1" == kustomize ]] && exit 0
echo "$(basename "$0")|$target|$*" >> "$STUB_LOG"
exit 1
"""
GIT_APP = """name: example
namespace: project-example
image: ghcr.io/example/example:1
source: {type: git, repo: https://example.invalid/a, registry: ghcr.io/example}
"""


def run(command, **extra):
    """Run a command with stubs and a leftover personal kubeconfig; return (result, calls)."""
    with tempfile.TemporaryDirectory() as tmp:
        home, stubs, log = Path(tmp, "home"), Path(tmp, "bin"), Path(tmp, "calls")
        (home / ".kube").mkdir(parents=True)
        (home / ".kube/config").write_text("leftover")
        Path(tmp, "example.app.yaml").write_text(GIT_APP)
        stubs.mkdir()
        for name in ("kubectl", "ssh", "scp", "mc", "docker", "curl", "k3d"):
            (stubs / name).write_text(STUB)
            (stubs / name).chmod(0o755)
        (stubs / "infisical").write_text("#!/bin/sh\necho value\n")
        (stubs / "infisical").chmod(0o755)
        python = str(Path(sys.executable).parent)
        env = {"HOME": str(home), "PATH": f"{stubs}:{python}:/usr/local/bin:/usr/bin:/bin",
               "STUB_LOG": str(log), "TMPDIR": tmp, **extra}
        command = [part.replace("{git_app}", f"{tmp}/example.app.yaml") for part in command]
        result = subprocess.run(command, cwd=ROOT, env=env, text=True, capture_output=True,
                                stdin=subprocess.DEVNULL, timeout=60)
        calls = [line.split("|", 2) for line in log.read_text().splitlines()] if log.exists() else []
        return result, calls, str(home / ".kube/config")


def cluster_scripts():
    files = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard", "infra/scripts/*.sh"],
                           cwd=ROOT, text=True, capture_output=True, check=True).stdout.split()
    return [f for f in files if re.search(r"\b(kubectl|ssh|scp)\b", (ROOT / f).read_text())]


class ClusterSelection(unittest.TestCase):
    def test_scripts_never_guess_a_cluster(self):
        commands = [["bash", script, *arguments] for script in cluster_scripts()
                    for arguments in ARGUMENTS.get(script, [[]])]
        self.assertGreater(len(commands), 30)
        with ThreadPoolExecutor(4) as pool:
            for command, (_, calls, leftover) in zip(commands, pool.map(run, commands)):
                with self.subTest(command=" ".join(command[1:])):
                    guessed = [c for c in calls if c[0] in ("ssh", "scp")
                               or c[0] == "kubectl" and c[1] in ("", leftover)]
                    self.assertEqual(guessed, [])

    def test_the_error_says_how_to_choose_a_cluster(self):
        for command in (["infra/scripts/deploy/reconcile-dev.sh"], ["infra/scripts/paas/paas.sh", "ps"],
                        ["infra/scripts/secrets/sync-all-from-catalog.sh"],
                        ["infra/scripts/paas/paas.sh", "deploy", APP, "--output", "json"]):
            with self.subTest(command=command):
                result, _, _ = run(["bash", *command])
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("No cluster selected", result.stdout + result.stderr)
                self.assertIn("KUBECONFIG", result.stdout + result.stderr)

    def test_a_chosen_cluster_is_used(self):
        with tempfile.NamedTemporaryFile(suffix=".yaml") as chosen:
            for command in (["infra/scripts/deploy/apply-project.sh", "project-pilot"],
                            ["infra/scripts/paas/paas.sh", "restart", APP],
                            ["infra/scripts/paas/paas.sh", "deploy", APP, "--output", "json"]):
                with self.subTest(command=command):
                    _, calls, _ = run(["bash", *command], KUBECONFIG=chosen.name, PAAS_ENV="dev")
                    self.assertEqual({c[1] for c in calls}, {chosen.name})

    def test_control_plane_never_guesses_a_cluster(self):
        code = ("import sys; from pathlib import Path; from paas_control_plane.k8s_runtime import run_kubectl;"
                "print(run_kubectl(Path('.'), sys.argv[1:]))")
        source = {"PYTHONPATH": str(ROOT / "control-plane/src")}
        result, calls, _ = run([sys.executable, "-c", code, "get", "pods"], **source)
        self.assertEqual(calls, [])
        self.assertIn("No cluster selected", result.stdout)

        # Rendering needs no cluster, and pods use their service account.
        result, _, _ = run([sys.executable, "-c", code, "kustomize", "."], **source)
        self.assertIn("(0,", result.stdout)
        _, calls, _ = run([sys.executable, "-c", code, "get", "pods"], PAAS_K8S_AUTH_MODE="incluster", **source)
        self.assertEqual(len(calls), 1)

    def test_nothing_refers_to_the_retired_servers(self):
        # Decision records keep the history.
        pattern = r"hetzner|(^|[^v])hcloud|paas-dev-k3s|\.kube/config\b"
        found = subprocess.run(
            ["git", "grep", "-nIiE", "--untracked", pattern, "--", ".", ":!docs/architecture/ADR-*",
             ":!infra/scripts/ci/test_cluster_selection.py"],
            cwd=ROOT, text=True, capture_output=True).stdout
        self.assertEqual(found, "")


if __name__ == "__main__":
    unittest.main()
