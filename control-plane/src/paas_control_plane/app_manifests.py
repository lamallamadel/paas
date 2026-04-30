from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

from .script_runtime import run_paas_script, script_error
from .app_readonly import find_app_contract


def app_manifests_json(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    output_dir = root / ".paas" / "rendered" / app_name
    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    returncode, stdout, stderr = run_paas_script(
        root,
        ["render", str(contract_path), str(output_dir)],
        timeout=30,
    )

    if returncode != 0:
        raise RuntimeError(script_error(returncode, stdout, stderr, action="render"))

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
