#!/usr/bin/env python3
"""Give a project its bucket in the S3 storage of the cloud provider (ADR-0015)."""
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 3:
    print("usage: render-service-s3.py <project.yaml> <output-dir>", file=sys.stderr)
    sys.exit(2)

project = yaml.safe_load(Path(sys.argv[1]).read_text())
out_dir = Path(sys.argv[2]).resolve()

s3 = (project.get("services") or {}).get("s3") or {}
if s3.get("mode", "none") == "none":
    sys.exit(0)

project_name = project["name"]
scope = project.get("scope", "project")
ns_override = (project.get("namespace") or {}).get("name")
namespace = ns_override or (f"platform-{project_name}" if scope == "platform" else f"project-{project_name}")
bucket = s3["shared"]


def write(filename: str, doc: dict) -> None:
    (out_dir / filename).write_text(yaml.safe_dump(doc, sort_keys=False))
    print(f"- {filename}")


# The keys come from the <project>-s3-credentials secret, which is not rendered.
write("service-s3-config.yaml", {
    "apiVersion": "v1",
    "kind": "ConfigMap",
    "metadata": {
        "name": f"{project_name}-s3-config",
        "namespace": namespace,
        "labels": {
            "app.kubernetes.io/name": "s3",
            "app.kubernetes.io/part-of": project_name,
            "app.kubernetes.io/component": "object-storage",
            "platform.scope": scope,
        },
    },
    "data": {
        "S3_ENDPOINT": bucket["endpoint"],
        "S3_REGION": bucket["region"],
        "S3_BUCKET": bucket["bucket"],
    },
})

# Projects have no outbound access by default. Network policies cannot name a host,
# so this opens HTTPS to the Internet, but not to the cluster or the private network.
write("networkpolicy-allow-s3-egress.yaml", {
    "apiVersion": "networking.k8s.io/v1",
    "kind": "NetworkPolicy",
    "metadata": {"name": "allow-s3-egress", "namespace": namespace},
    "spec": {
        "podSelector": {},
        "policyTypes": ["Egress"],
        "egress": [{
            "to": [{"ipBlock": {"cidr": "0.0.0.0/0", "except": [
                "10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16",
            ]}}],
            "ports": [{"protocol": "TCP", "port": 443}],
        }],
    },
})
