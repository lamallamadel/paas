#!/usr/bin/env python3
"""A project contract written by hand can be given to a control plane."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class ImportProject(unittest.TestCase):
    def run_import(self, text, root):
        return subprocess.run([sys.executable, str(ROOT / "control-plane/scripts/import-project.py"), "--root", str(root)],
                              input=text, capture_output=True, text=True, env={"PATH": "/usr/bin:/bin"})

    def test_only_a_valid_contract_is_kept(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "infra").mkdir()
            Path(tmp, "infra/scripts").symlink_to(ROOT / "infra/scripts")
            Path(tmp, "infra/platform-contract/examples").mkdir(parents=True)
            for schema in (ROOT / "infra/platform-contract").glob("*.schema.json"):
                Path(tmp, "infra/platform-contract", schema.name).symlink_to(schema)
            target = Path(tmp, "infra/platform-contract/examples/aether.project.yaml")
            text = (ROOT / "infra/platform-contract/staging/aether.project.yaml").read_text()

            for bad in (text.replace("scope: project", "scope: elsewhere"), "name: ../aether\nscope: project\n", "- a list\n"):
                self.assertNotEqual(self.run_import(bad, tmp).returncode, 0)
                self.assertFalse(target.exists())

            result = self.run_import(text, tmp)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertEqual(json.loads(result.stdout), {"name": "aether", "contractRegistered": False})
            self.assertEqual(target.read_text(), text)

            # An invalid new version does not replace the one in use.
            self.assertNotEqual(self.run_import(text.replace("port: 3004", "port: none"), tmp).returncode, 0)
            self.assertEqual(target.read_text(), text)


if __name__ == "__main__":
    unittest.main()
