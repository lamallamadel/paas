from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

from ._runtime import kubeconfig, shell_env
from .legacy_runtime import combined_output, extract_json_object, run_paas_json_raw
from .app_readonly import find_app_contract



def app_logs_json(root: Path, app_name: str, *, previous: bool = False) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    extra_args = ["--previous"] if previous else []

    returncode, stdout, stderr = run_paas_json_raw(
        root,
        "logs",
        selector=("--app", contract_path),
        extra_args=extra_args,
        timeout=60,
    )

    try:
        payload = extract_json_object(stdout)
    except Exception:
        payload = {
            "name": app_name,
            "namespace": "unknown",
            "pod": None,
            "container": None,
            "lines": [
                combined_output(stdout, stderr)
                or f"paas runtime helper exited with code {returncode}"
            ],
        }

    lines = payload.get("lines")
    if not isinstance(lines, list):
        lines = []
        payload["lines"] = lines

    payload["previous"] = previous
    payload["output"] = "\n".join(str(line) for line in lines)
    return payload


def app_logs_follow_process(
    root: Path,
    app_name: str,
    *,
    previous: bool = False,
) -> subprocess.Popen[str]:
    contract_path = find_app_contract(root, app_name)
    script = root / "infra" / "scripts" / "paas" / "paas.sh"
    if not script.exists():
        raise FileNotFoundError(f"paas script not found: {script}")

    kube_path = kubeconfig(root)
    args = ["bash", str(script), "logs", str(contract_path)]
    if kube_path:
        args.append(kube_path)
    args.append("--follow")
    if previous:
        args.append("--previous")

    return subprocess.Popen(
        args,
        cwd=str(root),
        env=shell_env(kube_path),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL,
        bufsize=1,
    )
