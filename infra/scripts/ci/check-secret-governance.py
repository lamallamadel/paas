from pathlib import Path
import subprocess
import sys
import yaml

ROOT = Path("infra/k3s/projects")

if not ROOT.exists():
    print("ERROR: infra/k3s/projects not found", file=sys.stderr)
    sys.exit(1)

errors = []
warnings = []

SECRET_KINDS = {"Secret"}
SUSPICIOUS_KEYS = [
    "password",
    "passwd",
    "token",
    "apikey",
    "api_key",
    "secret",
    "clientsecret",
    "client_secret",
]
PLACEHOLDER_MARKERS = [
    "CHANGE_ME",
    "REPLACE_ME",
    "TODO",
    "dummy",
    "example",
    "placeholder",
    "__PAAS_ADMIN_PASSWORD__",
    "__PAAS_DASHBOARD_CLIENT_SECRET__",
]

def tracked_project_dirs(root: Path):
    try:
      subprocess.run(
          ["git", "rev-parse", "--is-inside-work-tree"],
          check=True,
          stdout=subprocess.DEVNULL,
          stderr=subprocess.DEVNULL,
          text=True,
      )
      out = subprocess.check_output(
          ["git", "ls-files", f"{root.as_posix()}/*/kustomization.yaml"],
          text=True,
      )
      dirs = []
      for line in out.splitlines():
          line = line.strip()
          if not line:
              continue
          p = Path(line).parent
          if p.name == "_template":
              continue
          if p not in dirs:
              dirs.append(p)
      return sorted(dirs, key=lambda p: p.name), "git"
    except Exception:
      dirs = []
      for k in sorted(root.glob("*/kustomization.yaml")):
          p = k.parent
          if p.name == "_template":
              continue
          dirs.append(p)
      return dirs, "filesystem"

project_dirs, discovery_mode = tracked_project_dirs(ROOT)

if not project_dirs:
    print("ERROR: no project directories discovered under infra/k3s/projects", file=sys.stderr)
    sys.exit(1)

for project_dir in project_dirs:
    secret_files = []
    for y in project_dir.rglob("*.y*ml"):
        if "templates" in y.parts:
            continue
        try:
            with y.open("r", encoding="utf-8") as fh:
                docs = list(yaml.safe_load_all(fh))
        except Exception as exc:
            errors.append(f"{project_dir}: failed parsing {y.name}: {exc}")
            continue

        for doc in docs:
            if not isinstance(doc, dict):
                continue
            if doc.get("kind") in SECRET_KINDS:
                secret_files.append((y, doc))

    if not secret_files:
        continue

    external_doc = project_dir / "EXTERNAL-PREREQUISITES.md"
    if not external_doc.exists():
        warnings.append(
            f"{project_dir}: Secret manifest present but EXTERNAL-PREREQUISITES.md missing"
        )

    for path, doc in secret_files:
        metadata = doc.get("metadata") or {}
        name = metadata.get("name", "<unknown>")
        for section in ("stringData", "data"):
            payload = doc.get(section) or {}
            if not isinstance(payload, dict):
                continue
            for key, value in payload.items():
                key_l = str(key).lower()
                value_s = "" if value is None else str(value)

                if any(marker.lower() in value_s.lower() for marker in PLACEHOLDER_MARKERS):
                    continue

                if any(s in key_l for s in SUSPICIOUS_KEYS):
                    errors.append(
                        f"{project_dir}: {path.name} secret/{name} contains non-placeholder value for key '{key}'"
                    )

print("Secret governance check summary")
print(f" - project dirs checked: {len(project_dirs)}")
print(f" - discovery mode: {discovery_mode}")

if warnings:
    print("\nWarnings:")
    for w in warnings:
        print(f" - {w}")

if errors:
    print("\nErrors:", file=sys.stderr)
    for e in errors:
        print(f" - {e}", file=sys.stderr)
    sys.exit(1)

print("\nOK: secret governance validation passed.")
