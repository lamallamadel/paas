#!/usr/bin/env python3
"""k3d says that images were imported even when the copy failed: the script must look. k3d and docker are stubs."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[3] / "infra/scripts/dev/import-images.sh"
IMAGES = ["ghcr.io/x/one:dev", "ghcr.io/x/two:dev"]
# The copy works from the attempt number $WORKS_AT.
K3D = """#!/bin/bash
echo x >> "$STATE/attempts"
(( $(wc -l < "$STATE/attempts") >= WORKS_AT )) && printf '%s\\n' "$@" >> "$STATE/images"
echo "Successfully imported 2 image(s)"
"""
DOCKER = """#!/bin/bash
grep -qxF -- "${@: -1}" "$STATE/images" 2>/dev/null
"""


class ImportImages(unittest.TestCase):
    def run_script(self, works_at):
        with tempfile.TemporaryDirectory() as tmp:
            for name, text in (("k3d", K3D), ("docker", DOCKER), ("sleep", "#!/bin/bash\n")):
                Path(tmp, name).write_text(text)
                Path(tmp, name).chmod(0o755)
            result = subprocess.run(["bash", str(SCRIPT), "paas-dev", *IMAGES], capture_output=True, text=True,
                                    env={"PATH": f"{tmp}:{os.environ['PATH']}", "STATE": tmp, "WORKS_AT": str(works_at)})
            attempts = Path(tmp, "attempts")
            return result, len(attempts.read_text().splitlines()) if attempts.exists() else 0

    def test_copies_once(self):
        result, attempts = self.run_script(1)
        self.assertEqual((result.returncode, attempts), (0, 1), result.stderr)

    def test_copies_again_after_a_silent_failure(self):
        result, attempts = self.run_script(2)
        self.assertEqual((result.returncode, attempts), (0, 2), result.stderr)

    def test_gives_up_with_the_name_of_the_image(self):
        result, attempts = self.run_script(99)
        self.assertEqual((result.returncode, attempts), (1, 3))
        self.assertIn(IMAGES[0], result.stderr)


if __name__ == "__main__":
    unittest.main()
