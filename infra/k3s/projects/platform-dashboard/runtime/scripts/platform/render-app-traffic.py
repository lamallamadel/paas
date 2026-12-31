#!/usr/bin/env python3
"""Open the network of an app: to the apps of its project, to the Internet, and to the collection of its metrics.

A policy exists as soon as the contract has the field, even empty or false: applying a
contract never deletes anything, so this is how an access is taken back.
"""
import sys
from pathlib import Path

import yaml

import app_metrics

app = yaml.safe_load(Path(sys.argv[1]).read_text())
name, namespace = app["name"], app["namespace"]
itself = {"matchLabels": {"app.kubernetes.io/name": name}}
docs = []


def policy(suffix, selector, direction, rules):
    docs.append({
        "apiVersion": "networking.k8s.io/v1",
        "kind": "NetworkPolicy",
        "metadata": {"name": f"{name}-{suffix}", "namespace": namespace},
        "spec": {"podSelector": selector, "policyTypes": [direction.capitalize()], direction: rules},
    })


if app.get("scope", "project") == "project":
    if "dependsOn" in app:
        wanted = app["dependsOn"]
        targets = {"matchExpressions": [{"key": "app.kubernetes.io/name", "operator": "In", "values": wanted}]}
        policy("dependencies-egress", itself, "egress", [{"to": [{"podSelector": targets}]}] if wanted else [])
        policy("dependencies-ingress", targets if wanted else itself, "ingress",
               [{"from": [{"podSelector": itself}]}] if wanted else [])
    if "internetAccess" in app:
        # Policies cannot name a host. HTTPS only, and never to the cluster or a private network.
        policy("internet-egress", itself, "egress", [{
            "to": [{"ipBlock": {"cidr": "0.0.0.0/0", "except": [
                "10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16",
            ]}}],
            "ports": [{"protocol": "TCP", "port": 443}],
        }] if app["internetAccess"] else [])

    if app.get("metrics"):
        docs += app_metrics.resources(app)

print(yaml.safe_dump_all(docs, sort_keys=False) if docs else "# no traffic to open")
