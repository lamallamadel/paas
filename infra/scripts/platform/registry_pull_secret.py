#!/usr/bin/env python3
"""Give a project the credential that reads private images, when its apps ask for it.

Usage: registry_pull_secret.py <rendered-dir>

Runs before the deployment. PAAS_REGISTRY_PULL_CONFIG is a Docker config.json limited to
reading: the pods of the project can use it.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

import yaml

SECRET = "registry-pull"


def main(args):
    if len(args) != 1:
        print("usage: registry_pull_secret.py <rendered-dir>", file=sys.stderr)
        return 2
    rendered = Path(args[0])
    docs = [doc for path in rendered.rglob("*.yaml") for doc in yaml.safe_load_all(path.read_text()) if doc]
    wanted = any({"name": SECRET} in (doc["spec"]["template"]["spec"].get("imagePullSecrets") or [])
                 for doc in docs if doc.get("kind") == "Deployment")
    config = os.environ.get("PAAS_REGISTRY_PULL_CONFIG", "")
    if not wanted or not config:
        return 0

    path = rendered / "namespace.yaml"
    manifest = {
        "apiVersion": "v1", "kind": "Secret", "type": "kubernetes.io/dockerconfigjson",
        "metadata": {"name": SECRET, "namespace": yaml.safe_load(path.read_text())["metadata"]["name"]},
        "stringData": {".dockerconfigjson": config},
    }
    # Through standard input: other processes can read the arguments of a command.
    for command, stdin in ((["kubectl", "apply", "-f", str(path)], None),
                           (["kubectl", "apply", "-f", "-"], json.dumps(manifest))):
        result = subprocess.run(command, input=stdin, capture_output=True, text=True, check=False)
        if result.returncode != 0:
            print(result.stderr.strip() or "The registry credential could not be created", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
