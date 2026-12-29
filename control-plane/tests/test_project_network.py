#!/usr/bin/env python3
"""An app only reaches the apps it depends on, and the Internet when its contract asks for it."""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
NAME = "app.kubernetes.io/name"


def policies(apps):
    project = {"name": "acme", "apps": [{"image": "acme/x:1", "port": 80, "healthPath": "/", **app} for app in apps]}
    with tempfile.TemporaryDirectory() as tmp:
        path, out = Path(tmp) / "acme.project.yaml", Path(tmp) / "out"
        path.write_text(yaml.safe_dump(project))
        for script, args in (("validate-project-contract.py", []), ("render-project-bundle.py", [str(out)])):
            result = subprocess.run([sys.executable, str(ROOT / "infra/scripts/platform" / script), str(path), *args],
                                    capture_output=True, text=True)
            if result.returncode:
                raise AssertionError(result.stdout + result.stderr)
        built = subprocess.run(["kubectl", "kustomize", str(out)], check=True, capture_output=True, text=True).stdout
    return [d for d in yaml.safe_load_all(built) if d["kind"] == "NetworkPolicy"]


def matches(selector, name):
    if any(name not in e["values"] for e in selector.get("matchExpressions") or [] if e["key"] == NAME):
        return False
    return (selector.get("matchLabels") or {}).get(NAME, name) == name


def reaches(docs, source, target):
    """Kubernetes wants both sides to agree. Peers in other namespaces are left out."""
    def allowed(direction, peer, one, other):
        return any(matches(p["podSelector"], other) for d in docs if matches(d["spec"]["podSelector"], one)
                   for rule in d["spec"].get(direction) or [] for p in rule.get(peer) or []
                   if "podSelector" in p and "namespaceSelector" not in p)
    return allowed("egress", "to", source, target) and allowed("ingress", "from", target, source)


def internet(docs, app):
    return [block for d in docs if matches(d["spec"]["podSelector"], app) for rule in d["spec"].get("egress") or []
            for peer in rule.get("to") or [] if (block := peer.get("ipBlock"))]


class Network(unittest.TestCase):
    def test_dependencies_are_reachable_one_way(self):
        docs = policies([{"name": "ui", "dependsOn": ["api", "docs"]}, {"name": "api"}, {"name": "docs"}, {"name": "other"}])
        self.assertTrue(reaches(docs, "ui", "api") and reaches(docs, "ui", "docs"))
        for source, target in (("api", "ui"), ("other", "api"), ("ui", "other"), ("api", "docs")):
            self.assertFalse(reaches(docs, source, target), (source, target))

    def test_internet_is_closed_unless_asked(self):
        docs = policies([{"name": "api", "internetAccess": True}, {"name": "ui"}])
        block, = internet(docs, "api")
        self.assertIn("10.0.0.0/8", block["except"])
        self.assertIn("169.254.0.0/16", block["except"])
        self.assertEqual(internet(docs, "ui"), [])

    def test_access_can_be_taken_back(self):
        # Applying a contract never deletes a policy: it must be replaced by an empty one.
        before = {d["metadata"]["name"] for d in policies([{"name": "ui", "dependsOn": ["api"], "internetAccess": True}, {"name": "api"}])}
        docs = policies([{"name": "ui", "dependsOn": [], "internetAccess": False}, {"name": "api"}])
        self.assertEqual({d["metadata"]["name"] for d in docs}, before)
        self.assertFalse(reaches(docs, "ui", "api") or internet(docs, "ui"))


if __name__ == "__main__":
    unittest.main()
