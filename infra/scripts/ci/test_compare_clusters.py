"""The comparison of a restored cluster with the real one."""
import subprocess
import sys
import tempfile
import unittest
import json
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "backup/compare_clusters.py"


def item(kind, name, version="1", **fields):
    return {"kind": kind, "metadata": {"name": name, "namespace": "project-acme", "resourceVersion": version}, **fields}


STATE = [item("Namespace", "acme"), item("Deployment", "web"), item("Secret", "db", data={"color": "Ymx1ZQ=="})]


class CompareTest(unittest.TestCase):
    def run_script(self, *clusters):
        with tempfile.TemporaryDirectory() as tmp:
            files = []
            for index, items in enumerate(clusters):
                files.append(Path(tmp, f"{index}.json"))
                files[-1].write_text(json.dumps({"items": items}), encoding="utf-8")
            done = subprocess.run([sys.executable, str(SCRIPT), *map(str, files)], capture_output=True, text=True, check=False)
        self.assertNotIn("Ymx1ZQ", done.stdout + done.stderr)
        return done.returncode, done.stdout + done.stderr

    def test_same_state(self):
        code, text = self.run_script(STATE, STATE)
        self.assertEqual(code, 0, text)
        self.assertIn("Secret: 1", text)

    def test_what_changed_since_the_snapshot_is_only_listed(self):
        newer = [*STATE[:2], item("Secret", "db", "9", data={"color": "cmVk"}), item("Deployment", "new", "10")]
        code, text = self.run_script(STATE, newer)
        self.assertEqual(code, 0, text)
        self.assertIn("project-acme/new", text)

    def test_a_different_content_for_the_same_version_is_refused(self):
        code, text = self.run_script([*STATE[:2], item("Secret", "db", data={"color": "Z3JlZW4="})], STATE)
        self.assertEqual(code, 1, text)
        self.assertIn("project-acme/db", text)

    def test_an_empty_cluster_is_refused(self):
        self.assertEqual(self.run_script([item("Namespace", "default")])[0], 1)


if __name__ == "__main__":
    unittest.main()
