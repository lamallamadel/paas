from __future__ import annotations

import json
import subprocess
import tempfile
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Literal


ContractKind = Literal["app", "project"]


@dataclass(frozen=True)
class ValidationResult:
    valid: bool
    kind: str
    path: str
    errors: list[str]
    warnings: list[str]
    output: str


def repo_root(start: Path | None = None) -> Path:
    current = (start or Path(__file__)).resolve()
    for parent in [current, *current.parents]:
        if (parent / ".git").exists() and (parent / "infra").exists():
            return parent
    raise RuntimeError("repository root not found")


def validator_path(root: Path, kind: ContractKind) -> Path:
    if kind == "app":
        return root / "infra/scripts/platform/validate-app-contract.py"
    if kind == "project":
        return root / "infra/scripts/platform/validate-project-contract.py"
    raise ValueError(f"unsupported contract kind: {kind}")


def validate_contract_file(path: str | Path, kind: ContractKind, root: Path | None = None) -> ValidationResult:
    root_dir = root or repo_root()
    contract_path = Path(path).resolve()
    validator = validator_path(root_dir, kind)

    if not contract_path.exists():
        return ValidationResult(
            valid=False,
            kind=kind,
            path=str(contract_path),
            errors=[f"contract file not found: {contract_path}"],
            warnings=[],
            output="",
        )

    if not validator.exists():
        return ValidationResult(
            valid=False,
            kind=kind,
            path=str(contract_path),
            errors=[f"validator not found: {validator}"],
            warnings=[],
            output="",
        )

    result = subprocess.run(
        ["python3", str(validator), str(contract_path)],
        cwd=str(root_dir),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )

    combined = "\n".join(part for part in [result.stdout.strip(), result.stderr.strip()] if part)

    if result.returncode == 0:
        return ValidationResult(
            valid=True,
            kind=kind,
            path=str(contract_path),
            errors=[],
            warnings=[],
            output=combined,
        )

    return ValidationResult(
        valid=False,
        kind=kind,
        path=str(contract_path),
        errors=[combined or f"validator exited with code {result.returncode}"],
        warnings=[],
        output=combined,
    )


def validate_contract_yaml(yaml_text: str, kind: ContractKind, root: Path | None = None) -> ValidationResult:
    root_dir = root or repo_root()
    suffix = ".app.yaml" if kind == "app" else ".project.yaml"

    with tempfile.TemporaryDirectory(prefix="paas-control-plane-") as tmp:
        contract_path = Path(tmp) / f"draft{suffix}"
        contract_path.write_text(yaml_text, encoding="utf-8")
        return validate_contract_file(contract_path, kind, root_dir)


def validation_result_dict(result: ValidationResult) -> dict:
    return asdict(result)


def validation_result_json(result: ValidationResult) -> str:
    return json.dumps(validation_result_dict(result), indent=2, sort_keys=True)
