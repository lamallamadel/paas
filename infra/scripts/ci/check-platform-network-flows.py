#!/usr/bin/env python3
"""Check that declared NetworkPolicies allow the flows the platform needs, and no more.

Evaluates the output of `kubectl kustomize`, so a policy file missing from a
kustomization is caught too. Offline: no cluster access.
"""
import ipaddress
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
PROJECTS = ("platform-dashboard", "platform-shared", "platform-observability")

DASHBOARD = ("platform-dashboard", "paas-dashboard")
CONTROL_PLANE = ("platform-dashboard", "paas-control-plane")
WORKER = ("platform-dashboard", "paas-control-plane-operations-worker")
POSTGRES = ("platform-shared", "postgres")
AUTH = ("platform-shared", "auth")
PROMETHEUS = ("platform-observability", "prometheus")
LOKI = ("platform-observability", "loki")
GRAFANA = ("platform-observability", "grafana")
PROMTAIL = ("platform-observability", "promtail")
TRAEFIK = ("kube-system", "traefik")
TENANT = ("project-example", "example")
# Service IP, then the address behind it: policies may be evaluated after DNAT.
KUBE_API = (("10.43.0.1", 443), ("10.20.1.1", 6443))

REQUIRED = [
    (TRAEFIK, DASHBOARD, 3000),
    (TRAEFIK, AUTH, 8080),
    (DASHBOARD, CONTROL_PLANE, 8787),
    (DASHBOARD, AUTH, 8080),
    (DASHBOARD, LOKI, 3100),
    (CONTROL_PLANE, POSTGRES, 5432),
    (CONTROL_PLANE, PROMETHEUS, 9090),
    (WORKER, POSTGRES, 5432),
    (GRAFANA, PROMETHEUS, 9090),
    (GRAFANA, LOKI, 3100),
    (PROMTAIL, LOKI, 3100),
    *[(src, ip, port) for src in (CONTROL_PLANE, WORKER, PROMTAIL) for ip, port in KUBE_API],
]
FORBIDDEN = [
    (TENANT, CONTROL_PLANE, 8787),
    (TRAEFIK, CONTROL_PLANE, 8787),
    (TENANT, POSTGRES, 5432),
    (TENANT, PROMETHEUS, 9090),
    (TENANT, LOKI, 3100),
    *[(DASHBOARD, ip, port) for ip, port in KUBE_API if port == 6443],
]


def load():
    policies, labels = [], {}
    for project in PROJECTS:
        rendered = subprocess.run(
            ["kubectl", "kustomize", str(ROOT / "infra/k3s/projects" / project)],
            check=True, capture_output=True, text=True,
        ).stdout
        for doc in filter(None, yaml.safe_load_all(rendered)):
            if doc["kind"] == "NetworkPolicy":
                policies.append(doc)
            elif doc["kind"] in ("Deployment", "DaemonSet", "StatefulSet"):
                meta = doc["metadata"]
                labels[(meta["namespace"], meta["name"])] = doc["spec"]["template"]["metadata"]["labels"]
    return policies, labels


def selects(selector, labels):
    if set(selector) - {"matchLabels", "matchExpressions"}:
        raise ValueError(f"unsupported selector: {selector}")
    for expression in selector.get("matchExpressions") or []:
        if expression["operator"] != "In":
            raise ValueError(f"unsupported operator: {expression['operator']}")
        if labels.get(expression["key"]) not in expression["values"]:
            return False
    return all(labels.get(k) == v for k, v in (selector.get("matchLabels") or {}).items())


def peer_matches(peer, endpoint, labels, policy_ns):
    if "ipBlock" in peer:
        if peer["ipBlock"].get("except"):
            raise ValueError("ipBlock.except is not supported")
        return isinstance(endpoint, str) and \
            ipaddress.ip_address(endpoint) in ipaddress.ip_network(peer["ipBlock"]["cidr"])
    if isinstance(endpoint, str):
        return False
    namespace = endpoint[0]
    if "namespaceSelector" in peer:
        if not selects(peer["namespaceSelector"], {"kubernetes.io/metadata.name": namespace}):
            return False
    elif namespace != policy_ns:
        return False
    return selects(peer.get("podSelector") or {}, labels)


def side_allows(policies, labels, direction, local, remote, port):
    if isinstance(local, str):
        return True
    rules_key, peers_key = ("egress", "to") if direction == "Egress" else ("ingress", "from")
    applicable = [
        p for p in policies
        if p["metadata"]["namespace"] == local[0]
        and direction in p["spec"]["policyTypes"]
        and selects(p["spec"]["podSelector"], labels(local))
    ]
    if not applicable:
        return True
    remote_labels = {} if isinstance(remote, str) else labels(remote)
    for policy in applicable:
        for rule in policy["spec"].get(rules_key) or []:
            ports, peers = rule.get("ports"), rule.get(peers_key)
            if ports and not any(p.get("protocol", "TCP") == "TCP" and p.get("port") in (None, port) for p in ports):
                continue
            if not peers or any(peer_matches(p, remote, remote_labels, local[0]) for p in peers):
                return True
    return False


def main():
    policies, workloads = load()

    def labels(endpoint):
        if endpoint in workloads:
            return workloads[endpoint]
        if endpoint in (TRAEFIK, TENANT):
            return {"app.kubernetes.io/name": endpoint[1]}
        raise KeyError(f"workload not found in rendered manifests: {endpoint}")

    failures = 0
    for flows, expected in ((REQUIRED, True), (FORBIDDEN, False)):
        for src, dst, port in flows:
            egress = side_allows(policies, labels, "Egress", src, dst, port)
            ingress = side_allows(policies, labels, "Ingress", dst, src, port)
            if (egress and ingress) != expected:
                failures += 1
                show = lambda e: e if isinstance(e, str) else "/".join(e)
                want = "must be allowed" if expected else "must be blocked"
                print(f"FAIL {show(src)} -> {show(dst)}:{port} {want} (egress={egress}, ingress={ingress})")
    if failures:
        print(f"\n{failures} network flow(s) do not match expectations.", file=sys.stderr)
        return 1
    print(f"OK: {len(REQUIRED)} required flows allowed, {len(FORBIDDEN)} forbidden flows blocked.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
