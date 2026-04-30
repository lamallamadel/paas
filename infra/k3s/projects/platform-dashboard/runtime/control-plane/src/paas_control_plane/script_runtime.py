from __future__ import annotations

import subprocess
from pathlib import Path

from ._runtime import kubeconfig, shell_env


def paas_script(root: Path) -> Path:
    script = root / "infra" / "scripts" / "paas" / "paas.sh"
    if not script.exists():
        raise FileNotFoundError(f"paas script not found: {script}")
    return script


def script_error(returncode: int, stdout: str, stderr: str, *, action: str = "script") -> str:
    return stderr.strip() or stdout.strip() or f"{action} failed with code {returncode}"


def run_paas_script(
    root: Path,
    args: list[str],
    *,
    timeout: float = 30,
    with_kubeconfig: bool = False,
) -> tuple[int, str, str]:
    kube_path = kubeconfig(root) if with_kubeconfig else ""
    result = subprocess.run(
        ["bash", str(paas_script(root)), *args],
        cwd=str(root),
        env=shell_env(kube_path),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=timeout,
    )
    return result.returncode, result.stdout, result.stderr


def popen_paas_script(
    root: Path,
    args: list[str],
    *,
    with_kubeconfig: bool = False,
) -> subprocess.Popen[str]:
    kube_path = kubeconfig(root) if with_kubeconfig else ""
    final_args = ["bash", str(paas_script(root)), *args]

    return subprocess.Popen(
        final_args,
        cwd=str(root),
        env=shell_env(kube_path),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL,
        bufsize=1,
    )
