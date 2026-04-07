#!/usr/bin/env python3
"""Render telemetry manifests (ServiceMonitor) for a project."""
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 3:
    print("usage: render-telemetry.py <project.yaml> <output-dir>", file=sys.stderr)
    sys.exit(2)

project = yaml.safe_load(Path(sys.argv[1]).read_text())
out_dir = Path(sys.argv[2]).resolve()

telemetry = project.get("telemetry") or {}
metrics_enabled = telemetry.get("metrics", True)

if not metrics_enabled:
    sys.exit(0)

project_name = project["name"]
scope = project.get("scope", "project")
ns_override = (project.get("namespace") or {}).get("name")
namespace = ns_override or (f"platform-{project_name}" if scope == "platform" else f"project-{project_name}")

service_monitor = {
    "apiVersion": "monitoring.coreos.com/v1",
    "kind": "ServiceMonitor",
    "metadata": {
        "name": f"{project_name}-monitor",
        "namespace": namespace,
        "labels": {
            "app.kubernetes.io/part-of": project_name,
            "platform.scope": scope,
        },
    },
    "spec": {
        "selector": {
            "matchLabels": {
                "app.kubernetes.io/part-of": project_name,
            },
        },
        "namespaceSelector": {
            "matchNames": [namespace],
        },
        "endpoints": [
            {"port": "http", "interval": "30s"},
        ],
    },
}

(out_dir / "servicemonitor.yaml").write_text(yaml.safe_dump(service_monitor, sort_keys=False))
print(f"- servicemonitor.yaml")
