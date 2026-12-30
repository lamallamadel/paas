from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any

from ._runtime import shell_env
from .app_readonly import find_app_contract
from .embedded_apps import bundle_options


def app_manifests_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    output_dir = root / ".paas" / "rendered" / app_name
    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    renderer = root / "infra" / "scripts" / "platform" / "render-app-bundle.py"
    if not renderer.exists():
        raise FileNotFoundError(f"app renderer not found: {renderer}")

    result = subprocess.run(
        ["python3", str(renderer), str(contract_path), str(output_dir), *bundle_options(root, contract_path)],
        cwd=str(root),
        env=shell_env(""),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=30,
    )

    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip() or f"render failed with code {result.returncode}")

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
