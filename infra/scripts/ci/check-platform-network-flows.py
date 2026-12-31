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
PROJECTS = ("platform-dashboard", "platform-shared", "platform-observability", "platform-builds")

DASHBOARD = ("platform-dashboard", "paas-dashboard")
CONTROL_PLANE = ("platform-dashboard", "paas-control-plane")
WORKER = ("platform-dashboard", "paas-control-plane-operations-worker")
POSTGRES = ("platform-shared", "postgres")
AUTH = ("platform-shared", "auth")
PROMETHEUS = ("platform-observability", "prometheus")
LOKI = ("platform-observability", "loki")
GRAFANA = ("platform-observability", "grafana")
ALLOY = ("platform-observability", "alloy")
KUBE_STATE = ("platform-observability", "kube-state-metrics")
ALERTMANAGER = ("platform-observability", "alertmanager")
CERT_MANAGER = ("cert-manager", "cert-manager")
TRAEFIK = ("kube-system", "traefik")
TENANT = ("project-example", "example")
# Pods of the image builds, which run code of the projects.
BUILD = ("platform-builds", "build")

REQUIRED = [
    (TRAEFIK, DASHBOARD, 3000),
    (TRAEFIK, AUTH, 8080),
    (DASHBOARD, CONTROL_PLANE, 8787),
    (DASHBOARD, AUTH, 8080),
    (DASHBOARD, LOKI, 3100),
    (CONTROL_PLANE, POSTGRES, 5432),
    (CONTROL_PLANE, PROMETHEUS, 9090),
    (WORKER, POSTGRES, 5432),
    (ALLOY, LOKI, 3100),
    (PROMETHEUS, KUBE_STATE, 8080),
    (PROMETHEUS, CERT_MANAGER, 9402),
    (PROMETHEUS, CONTROL_PLANE, 8787),
    (PROMETHEUS, TENANT, 9100),
    (BUILD, "140.82.121.3", 443),
    (BUILD, "151.101.2.132", 80),
]
# Grafana runs in dev only: the dashboard is the interface of the staging.
REQUIRED_DEV = [
    (GRAFANA, PROMETHEUS, 9090),
    (GRAFANA, LOKI, 3100),
]
# The alerts leave by e-mail, from the staging only.
REQUIRED_STAGING = [
    (PROMETHEUS, ALERTMANAGER, 9093),
    (ALERTMANAGER, "44.208.1.1", 2587),
]
FORBIDDEN = [
    (PROMETHEUS, POSTGRES, 5432),
    (PROMETHEUS, "140.82.121.3", 443),
    (TENANT, ALERTMANAGER, 9093),
    (TENANT, KUBE_STATE, 8080),
    (ALERTMANAGER, "10.30.0.10", 6443),
    (ALERTMANAGER, POSTGRES, 2587),
    (KUBE_STATE, "140.82.121.3", 443),
    (ALLOY, PROMETHEUS, 9090),
    (TENANT, ALLOY, 12345),
    (TENANT, CONTROL_PLANE, 8787),
    (TRAEFIK, CONTROL_PLANE, 8787),
    (TENANT, POSTGRES, 5432),
    (TENANT, PROMETHEUS, 9090),
    (TENANT, LOKI, 3100),
    (TENANT, BUILD, 443),
    (BUILD, CONTROL_PLANE, 8787),
    (BUILD, POSTGRES, 5432),
    (BUILD, TENANT, 443),
    (BUILD, "169.254.169.254", 80),
    (BUILD, "192.168.1.1", 443),
    (BUILD, "140.82.121.3", 22),
]


def api_flows(address):
    # Service IP, then the address behind it: policies may be evaluated after DNAT.
    api = (("10.43.0.1", 443), (address, 6443))
    return ([(src, ip, port) for src in (CONTROL_PLANE, WORKER, ALLOY, PROMETHEUS, KUBE_STATE) for ip, port in api]
            + [(PROMETHEUS, address, 10250)],
            [(src, ip, port) for src in (DASHBOARD, BUILD) for ip, port in api if (src, port) != (DASHBOARD, 443)]
            + [(src, address, 10250) for src in (ALLOY, LOKI, BUILD)])


def load(root):
    policies, labels = [], {}
    for project in PROJECTS:
        rendered = subprocess.run(
            ["kubectl", "kustomize", str(root / project)],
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
        if not isinstance(endpoint, str):
            return False
        inside = [ipaddress.ip_address(endpoint) in ipaddress.ip_network(cidr)
                  for cidr in [peer["ipBlock"]["cidr"], *(peer["ipBlock"].get("except") or [])]]
        return inside[0] and not any(inside[1:])
    if isinstance(endpoint, str):
        return False
    namespace = endpoint[0]
    if "namespaceSelector" in peer:
        scope = "project" if namespace.startswith("project-") else "shared"
        if not selects(peer["namespaceSelector"], {"kubernetes.io/metadata.name": namespace, "platform.scope": scope}):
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


def check(environment, root):
    policies, workloads = load(root)
    address = yaml.safe_load((ROOT / f"infra/environments/{environment}.yaml").read_text())["kubeApiAddress"]
    api_required, api_forbidden = api_flows(address)
    required = REQUIRED + api_required + (REQUIRED_DEV if environment == "dev" else REQUIRED_STAGING)
    forbidden = FORBIDDEN + api_forbidden

    def labels(endpoint):
        if endpoint in workloads:
            return workloads[endpoint]
        if endpoint in (TRAEFIK, TENANT, BUILD, CERT_MANAGER, ALERTMANAGER):
            return {"app.kubernetes.io/name": endpoint[1]}
        raise KeyError(f"workload not found in rendered manifests: {endpoint}")

    failures = 0
    for flows, expected in ((required, True), (forbidden, False)):
        for src, dst, port in flows:
            egress = side_allows(policies, labels, "Egress", src, dst, port)
            ingress = side_allows(policies, labels, "Ingress", dst, src, port)
            if (egress and ingress) != expected:
                failures += 1
                show = lambda e: e if isinstance(e, str) else "/".join(e)
                want = "must be allowed" if expected else "must be blocked"
                print(f"FAIL {environment}: {show(src)} -> {show(dst)}:{port} {want} (egress={egress}, ingress={ingress})")
    if not failures:
        print(f"OK {environment}: {len(required)} required flows allowed, {len(forbidden)} forbidden flows blocked.")
    return failures


def main():
    failures = (check("dev", ROOT / "infra/k3s/projects")
                + check("staging", ROOT / "infra/k3s/environments/staging"))
    if failures:
        print(f"\n{failures} network flow(s) do not match expectations.", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
