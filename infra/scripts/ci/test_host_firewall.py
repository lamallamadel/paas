#!/usr/bin/env python3
"""The firewall of the servers, with real packets between isolated networks. Needs terraform and nft."""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TEMPLATE = ROOT / "infra/terraform/environments/staging/firewall.sh.tftpl"
NODE, VISITOR = "198.51.100.10", "198.51.100.20"
PRIVATE, WORKER, POD = "10.30.0.10", "10.30.0.11", "10.42.0.5"


def render(server):
    variables = json.dumps({"server": server, "private_cidr": "10.30.0.0/24"})
    with tempfile.TemporaryDirectory() as tmp:
        out = subprocess.run(["terraform", "console"], cwd=tmp, capture_output=True, text=True, check=True,
                             input=f"jsonencode(templatefile({json.dumps(str(TEMPLATE))}, {variables}))\n")
    return json.loads(json.loads(out.stdout))


def rules(script):
    return re.search(r"<<'NFT'\n(.*?)^NFT$", script, re.S | re.M).group(1)


# A node with a public and a private side, and a pod behind the same redirection as K3s.
SETUP = f"""
set -e
mount -t tmpfs none /run
for n in node visitor worker pod; do ip netns add $n; ip -n $n link set lo up; done
link() {{ ip link add $1 netns node type veth peer name eth0 netns $2; ip -n node link set $1 up; ip -n $2 link set eth0 up; }}
link ens3 visitor; link ens4 worker; link cni0 pod
ip -n node addr add {NODE}/24 dev ens3
ip -n node addr add {PRIVATE}/24 dev ens4
ip -n node addr add 10.42.0.1/24 dev cni0
ip -n node route add default via {VISITOR}
ip -n visitor addr add {VISITOR}/24 dev eth0
ip -n visitor addr add {WORKER}/32 dev eth0  # pretends to be another server
ip -n worker addr add {WORKER}/24 dev eth0
ip -n pod addr add {POD}/24 dev eth0
ip -n pod route add default via 10.42.0.1
ip netns exec node sh -c 'echo 1 > /proc/sys/net/ipv4/ip_forward'
ip netns exec node $NFT -f - <<'EOF'
table ip nat {{
  chain prerouting {{ type nat hook prerouting priority dstnat;
    fib daddr type local tcp dport {{ 80, 443, 30080 }} dnat to {POD}:80; }}
  chain postrouting {{ type nat hook postrouting priority srcnat; ip saddr 10.42.0.0/16 oifname "ens3" masquerade; }}
}}
EOF
"""

LISTEN = """
import socket, sys, threading
def serve(p):
    s = socket.create_server(("", int(p)), backlog=50)
    while True: s.accept()[0].close()
for p in sys.argv[1:]: threading.Thread(target=serve, args=(p,)).start()
"""

CONNECT = """
import socket, sys
source, host, port = sys.argv[1:]
try: socket.create_connection((host, int(port)), 1.5, (source, 0) if source else None).close(); print("open")
except OSError: print("closed")
"""


def inside(files):
    """Runs in its own network: prints which connections pass, for each version of the firewall."""
    nft = os.environ["NFT"]
    subprocess.run(["bash", "-c", SETUP], check=True)
    ns = lambda name, *cmd: ["ip", "netns", "exec", name, *cmd]
    listeners = [subprocess.Popen(ns(name, sys.executable, "-c", LISTEN, *ports)) for name, ports in
                 (("node", ("22", "6443", "10250")), ("pod", ("80",)), ("visitor", ("443",)))]
    attempts = {
        **{f"visitor {p}": ("visitor", VISITOR, NODE, p) for p in (22, 80, 443, 6443, 10250, 30080)},
        **{f"worker {p}": ("worker", "", PRIVATE, p) for p in (22, 6443, 10250)},
        "pod to node": ("pod", "", PRIVATE, 6443), "pod to internet": ("pod", "", VISITOR, 443),
        "node to internet": ("node", "", VISITOR, 443), "node to itself": ("node", "", NODE, 6443),
        "node to pod": ("node", "", POD, 80),
    }
    results = {}
    try:
        time.sleep(1)
        for name, path in [("none", None), *files.items()]:
            for _ in range(2 if path else 0):  # it can be loaded again
                subprocess.run(ns("node", nft, "-f", path), check=True)
            running = {k: subprocess.Popen(ns(n, sys.executable, "-c", CONNECT, src, dst, str(port)), stdout=-1, text=True)
                       for k, (n, src, dst, port) in attempts.items()}
            results[name] = sorted(k for k, p in running.items() if p.communicate()[0].strip() == "open")
            # A forged source gets no answer: count what the firewall lets through instead.
            if path:
                subprocess.run(ns("node", nft, "add table inet seen; add chain inet seen c { type filter hook prerouting priority -140; }; "
                                  "flush chain inet seen c; add rule inet seen c udp dport 8472 counter"), check=True)
                for sender in ("visitor", "worker"):
                    subprocess.run(ns(sender, sys.executable, "-c", "import socket\ns = socket.socket(2, 2)\n"
                                      f"s.bind(('{WORKER}', 0))\ns.sendto(b'x', ('{PRIVATE if sender == 'worker' else NODE}', 8472))"), check=True)
                    time.sleep(0.3)
                    out = subprocess.run(ns("node", nft, "list", "chain", "inet", "seen", "c"), capture_output=True, text=True).stdout
                    results[f"{name} vxlan after {sender}"] = int(re.search(r"packets (\d+)", out).group(1))
    finally:
        for p in listeners:
            p.kill()
    print("RESULT" + json.dumps(results))


class HostFirewall(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scripts = {"server": render(True), "agent": render(False)}
        with tempfile.TemporaryDirectory() as tmp:
            files = {}
            for role, script in cls.scripts.items():
                files[role] = f"{tmp}/{role}.nft"
                Path(files[role]).write_text(rules(script))
            env = {**os.environ, "NFT": os.environ.get("NFT", "nft")}
            # GitHub runners forbid user namespaces, but give sudo.
            prefix = ["sudo", "-n", "-E", "unshare", "-nm"] if os.environ.get("CI") else ["unshare", "-rnm"]
            run = subprocess.run([*prefix, sys.executable, __file__, "--inside", json.dumps(files)], env=env, capture_output=True, text=True, timeout=100)
        line = next((l for l in run.stdout.splitlines() if l.startswith("RESULT")), None)
        assert line, run.stdout + run.stderr
        cls.results = json.loads(line[6:])

    CLUSTER = {"worker 22", "worker 6443", "worker 10250", "pod to node", "pod to internet",
               "node to internet", "node to itself", "node to pod"}

    def test_the_trial_can_see_an_open_port(self):
        self.assertLessEqual({"visitor 22", "visitor 80", "visitor 6443", "visitor 10250", "visitor 30080"}, set(self.results["none"]))

    def test_server(self):
        self.assertEqual(set(self.results["server"]), self.CLUSTER | {"visitor 22", "visitor 80", "visitor 443"})

    def test_agent(self):
        self.assertEqual(set(self.results["agent"]), self.CLUSTER)

    def test_only_the_private_network_reaches_the_pod_network(self):
        for role in ("server", "agent"):
            self.assertEqual([self.results[f"{role} vxlan after {s}"] for s in ("visitor", "worker")], [0, 1])

    def test_ssh_only_accepts_keys(self):
        for script in self.scripts.values():
            path, settings = re.search(r"cat > (/etc/ssh/sshd_config\.d/\S+) <<'SSHD'\n(.*?)^SSHD$", script, re.S | re.M).groups()
            # The first value wins, and cloud images have their own files.
            self.assertTrue(Path(path).name.startswith("00-"))
            self.assertEqual(set(settings.split("\n")) - {""}, {"PasswordAuthentication no", "KbdInteractiveAuthentication no", "PermitRootLogin no"})

    def test_runs_before_ssh_and_at_each_boot(self):
        for script in self.scripts.values():
            # cloud-init runs boothooks before it lets ssh start.
            self.assertTrue(script.startswith("#cloud-boothook\n#!/bin/sh\n"))
            self.assertEqual(subprocess.run(["sh", "-n"], input=script, text=True).returncode, 0)
            self.assertIn("Before=network-pre.target", script)
            self.assertIn("systemctl enable paas-firewall", script)


if __name__ == "__main__":
    inside(json.loads(sys.argv[2])) if sys.argv[1:2] == ["--inside"] else unittest.main()
