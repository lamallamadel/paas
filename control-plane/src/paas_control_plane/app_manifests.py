from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

from .app_readonly import find_app_contract


def _shell_env() -> dict[str, str]:
    env = dict(os.environ)
    home = env.get("HOME", "/home/ubuntu")
    env["PATH"] = f"{home}/bin:{env.get('PATH', '')}"
    return env


def app_manifests_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    render_script = root / "infra" / "scripts" / "paas" / "paas.sh"
    if not render_script.exists():
        raise FileNotFoundError(f"paas render script not found: {render_script}")

    output_dir = root / ".paas" / "rendered" / app_name
    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    result = subprocess.run(
        ["bash", str(render_script), "render", str(contract_path), str(output_dir)],
        cwd=str(root),
        env=_shell_env(),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=60,
    )

    if result.returncode != 0:
        detail = result.stderr.strip() or result.stdout.strip() or f"render failed with code {result.returncode}"
        raise RuntimeError(detail)

    manifests: list[dict[str, str]] = []
    for path in sorted(output_dir.iterdir()):
        if not path.is_file():
            continue
        if path.suffix not in {".yaml", ".yml"}:
            continue
        manifests.append(
            {
                "name": path.name,
                "content": path.read_text(encoding="utf-8"),
            }
        )

    if not manifests:
        raise RuntimeError("render produced no manifest files")

    return {
        "outputDir": str(output_dir),
        "manifests": manifests,
    }
