from __future__ import annotations

import subprocess
from pathlib import Path


def combined_output(stdout: str, stderr: str) -> str:
    return "\n".join(part for part in [stdout.strip(), stderr.strip()] if part)


def run_validator_script(
    root: Path,
    validator: Path,
    contract_path: Path,
) -> tuple[int, str, str]:
    result = subprocess.run(
        ["python3", str(validator), str(contract_path)],
        cwd=str(root),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    return result.returncode, result.stdout, result.stderr
