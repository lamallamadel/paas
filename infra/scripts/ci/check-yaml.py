from pathlib import Path
import sys
import yaml

ROOTS = [
    Path("infra/k3s"),
    Path(".github/workflows"),
]

errors = []

def should_skip(path: Path) -> bool:
    parts = set(path.parts)
    if ".git" in parts:
        return True
    if "templates" in parts:
        return True
    return False

for root in ROOTS:
    if not root.exists():
        continue
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        if path.suffix.lower() not in {".yml", ".yaml"}:
            continue
        if should_skip(path):
            continue
        try:
            with path.open("r", encoding="utf-8") as fh:
                list(yaml.safe_load_all(fh))
        except Exception as exc:
            errors.append(f"{path}: {exc}")

if errors:
    print("YAML validation errors detected:", file=sys.stderr)
    for err in errors:
        print(f" - {err}", file=sys.stderr)
    sys.exit(1)

print("OK: YAML syntax validation passed.")
