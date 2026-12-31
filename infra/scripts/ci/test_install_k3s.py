#!/usr/bin/env python3
"""The servers get the right K3s configuration, without exposing the token. Offline: ssh is a stub."""
import json
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
SCRIPT = ROOT / "infra/scripts/bootstrap/install-k3s.sh"
TOKEN = "a1" * 20
CLUSTER = {"environment": "staging", "entry": "203.0.113.10", "ssh_user": "ubuntu", "nodes": [
    {"name": "worker-1", "role": "agent", "address": "10.30.0.11", "volume": "11111111-2222-3333-4444-555555555555"},
    {"name": "server-1", "role": "server", "address": "10.30.0.10", "volume": "aaaaaaaa-2222-3333-4444-555555555555"}]}
STUB = """#!/bin/bash
n=$(date +%s%N)$$  # both sides of a pipe start together
printf '%s\\n' "$*" > "$LOG/$n.args"
[[ "$(basename "$0")" == ssh && "$*" == *"bash -s"* ]] && cat > "$LOG/$n.in"
[[ "$*" == *k3s.yaml* ]] && echo "server: https://127.0.0.1:6443"
exit 0
"""


class InstallK3s(unittest.TestCase):
    def run_script(self, *args, cluster=CLUSTER, **env):
        with tempfile.TemporaryDirectory() as tmp:
            # A copy: the script writes the kubeconfig in the repository.
            for name in ("infra/scripts/bootstrap/install-k3s.sh", "infra/scripts/bootstrap/tunnel.sh", "infra/environments/staging.yaml"):
                target = Path(tmp, "repo", name)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((ROOT / name).read_bytes())
            stubs, log = Path(tmp, "bin"), Path(tmp, "log")
            stubs.mkdir(), log.mkdir()
            for name in ("ssh", "kubectl"):
                (stubs / name).write_text(STUB)
                (stubs / name).chmod(0o755)
            Path(tmp, "cluster.json").write_text(json.dumps(cluster))
            result = subprocess.run(
                ["bash", f"{tmp}/repo/infra/scripts/bootstrap/install-k3s.sh", f"{tmp}/cluster.json", *args],
                capture_output=True, text=True, stdin=subprocess.DEVNULL,
                env={"PATH": f"{stubs}:{os.environ['PATH']}", "HOME": tmp, "LOG": str(log), "PAAS_ENV": "staging",
                     "K3S_TOKEN": TOKEN, **env})
            files = {p.name: p.read_text() for p in log.iterdir()}
            kubeconfig = Path(tmp, "repo/.kube/paas-staging.yaml")
            mode = (kubeconfig.stat().st_mode & 0o777, kubeconfig.read_text()) if kubeconfig.exists() else None
        return result, files, mode

    def config(self, node):
        result, _, _ = self.run_script("--print-config", node)
        self.assertEqual(result.returncode, 0, result.stderr)
        return yaml.safe_load(result.stdout)

    def test_server(self):
        config = self.config("server-1")
        # The policies of the platform only open the API at this address.
        address = yaml.safe_load((ROOT / "infra/environments/staging.yaml").read_text())["kubeApiAddress"]
        self.assertEqual((config["node-ip"], config["advertise-address"]), (address, address))
        self.assertIs(config["secrets-encryption"], True)
        self.assertIs(config["cluster-init"], True)
        self.assertEqual(config["write-kubeconfig-mode"], "0600")
        # K3s ignores the secret as soon as another S3 setting is given.
        self.assertEqual([key for key in config if key.startswith("etcd-s3")], ["etcd-s3", "etcd-s3-config-secret"])
        catalog = yaml.safe_load((ROOT / "infra/secrets/catalog.staging.yaml").read_text())["secrets"]
        self.assertIn(("kube-system", config["etcd-s3-config-secret"]), [(s["namespace"], s["secretName"]) for s in catalog])

    def test_agent(self):
        self.assertEqual(self.config("worker-1"), {"node-name": "worker-1", "node-ip": "10.30.0.11", "token": TOKEN,
                                                   "resolv-conf": "/etc/rancher/k3s/resolv.conf", "server": "https://10.30.0.10:6443"})

    def test_resolvers(self):
        # The private network of OVHcloud announces resolvers that refuse every question.
        self.assertEqual(self.config("server-1")["resolv-conf"], "/etc/rancher/k3s/resolv.conf")
        _, files, _ = self.run_script()
        scripts = [text for name, text in files.items() if name.endswith(".in")]
        self.assertEqual(len(scripts), 2)
        for script in scripts:
            written = re.search(r"^RESOLVERS='([^']+)'$", script, re.M).group(1).splitlines()
            self.assertGreaterEqual(len(written), 2)
            for line in written:
                self.assertRegex(line, r"^nameserver \d+\.\d+\.\d+\.\d+$")
                self.assertNotIn(" 10.", line)
            self.assertLess(script.find("> /etc/rancher/k3s/resolv.conf"), script.find("INSTALL_K3S_VERSION="))

    def test_same_version_as_the_tested_one(self):
        image = yaml.safe_load((ROOT / "infra/scripts/dev/k3d.yaml").read_text())["image"].split(":")[1]
        self.assertEqual(re.search(r"^K3S_VERSION=(\S+)$", SCRIPT.read_text(), re.M).group(1).replace("+", "-"), image)

    def test_install(self):
        result, files, (mode, kubeconfig) = self.run_script()
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = [files[name].strip() for name in sorted(files, key=lambda n: int(n.split(".")[0])) if name.endswith(".args")]
        self.assertNotIn(TOKEN, "".join(calls) + result.stdout + result.stderr)
        installs = [c for c in calls if "bash -s" in c]
        self.assertIn("ubuntu@203.0.113.10 sudo", installs[0])  # the server first, the others through it
        self.assertIn("-J ubuntu@203.0.113.10 ubuntu@10.30.0.11", installs[1])
        for script in (text for name, text in files.items() if name.endswith(".in")):
            self.assertIn(TOKEN, script)
            self.assertEqual(subprocess.run(["bash", "-n"], input=script, text=True).returncode, 0)
            # Otherwise pods talk through the public side, which the firewall closes.
            self.assertIn("flannel-iface", script)
            # Refused before K3s listens on a server that is open to everyone.
            self.assertLess(0, script.find("nft list table inet paas_firewall"))
            self.assertLess(script.find("nft list table inet paas_firewall"), script.find("INSTALL_K3S_VERSION="))
        self.assertEqual((mode, kubeconfig.strip()), (0o600, "server: https://127.0.0.1:16443"))
        # The API is not public: kubectl goes through SSH.
        self.assertTrue([c for c in calls if "-L 127.0.0.1:16443:127.0.0.1:6443 ubuntu@203.0.113.10" in c], calls)
        self.assertTrue([c for c in calls if "paas-environment" in c and "name=staging" in c])

    def test_refuses_the_wrong_cluster(self):
        moved = json.loads(json.dumps(CLUSTER))
        moved["nodes"][1]["address"] = "10.30.0.99"
        for change in ({"cluster": {**CLUSTER, "environment": "production"}}, {"cluster": moved}, {"K3S_TOKEN": ""}, {"K3S_TOKEN": "short"}):
            result, files, _ = self.run_script(**change)
            self.assertNotEqual(result.returncode, 0, change)
            self.assertEqual(files, {})


if __name__ == "__main__":
    unittest.main()
