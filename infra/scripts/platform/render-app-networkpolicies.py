#!/usr/bin/env python3
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 2:
    print("usage: render-app-networkpolicies.py <app.yaml>", file=sys.stderr)
    sys.exit(2)

app = yaml.safe_load(Path(sys.argv[1]).read_text())

name = app["name"]
namespace = app["namespace"]
scope = app.get("scope", "project")
ingress_cfg = app.get("ingress")
service_cfg = app.get("service", {})
service_ports = service_cfg.get("ports") or []
if "port" in service_cfg:
    service_port = service_cfg["port"]
elif service_ports:
    service_port = service_ports[0]["port"]
else:
    service_port = app["port"]

if scope != "project":
    print("# no project networkpolicies for non-project scope")
    sys.exit(0)

docs = [
    {
        "apiVersion": "networking.k8s.io/v1",
        "kind": "NetworkPolicy",
        "metadata": {
            "name": "deny-all",
            "namespace": namespace,
        },
        "spec": {
            "podSelector": {},
            "policyTypes": ["Ingress", "Egress"],
        },
    },
    {
        "apiVersion": "networking.k8s.io/v1",
        "kind": "NetworkPolicy",
        "metadata": {
            "name": "allow-dns-egress",
            "namespace": namespace,
        },
        "spec": {
            "podSelector": {},
            "policyTypes": ["Egress"],
            "egress": [
                {
                    "to": [{"namespaceSelector": {}}],
                    "ports": [
                        {"protocol": "UDP", "port": 53},
                        {"protocol": "TCP", "port": 53},
                    ],
                }
            ],
        },
    },
]

if ingress_cfg:
    docs.append(
        {
            "apiVersion": "networking.k8s.io/v1",
            "kind": "NetworkPolicy",
            "metadata": {
                "name": "allow-ingress-from-traefik",
                "namespace": namespace,
            },
            "spec": {
                "podSelector": {
                    "matchLabels": {
                        "app.kubernetes.io/name": name
                    }
                },
                "policyTypes": ["Ingress"],
                "ingress": [
                    {
                        "from": [
                            {
                                "namespaceSelector": {
                                    "matchLabels": {
                                        "kubernetes.io/metadata.name": "kube-system"
                                    }
                                },
                                "podSelector": {
                                    "matchLabels": {
                                        "app.kubernetes.io/name": "traefik"
                                    }
                                },
                            }
                        ],
                        "ports": [
                            {
                                "protocol": "TCP",
                                "port": service_port,
                            }
                        ],
                    }
                ],
            },
        }
    )

print(yaml.safe_dump_all(docs, sort_keys=False))
