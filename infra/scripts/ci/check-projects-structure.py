from pathlib import Path
import subprocess
import sys

ROOT = Path("infra/k3s/projects")

if not ROOT.exists():
    print("ERROR: infra/k3s/projects not found", file=sys.stderr)
    sys.exit(1)

errors = []
warnings = []

TEMPLATE_DIR = ROOT / "_template"

def tracked_project_dirs(root: Path):
    try:
        out = subprocess.check_output(
            ["git", "ls-files", f"{root.as_posix()}/*/kustomization.yaml"],
            text=True,
        )
    except subprocess.CalledProcessError:
        return []

    dirs = []
    for line in out.splitlines():
        line = line.strip()
        if not line:
            continue
        p = Path(line).parent
        if p.parent != root:
            continue
        if p.name == "_template":
            continue
        if p not in dirs:
            dirs.append(p)
    return sorted(dirs, key=lambda p: p.name)

def has_any(project_dir: Path, names):
    return any((project_dir / n).exists() for n in names)

project_dirs = tracked_project_dirs(ROOT)

if not TEMPLATE_DIR.exists():
    errors.append("Missing template directory: infra/k3s/projects/_template")

if not project_dirs:
    warnings.append("No tracked project directories with kustomization.yaml found under infra/k3s/projects")

for project_dir in project_dirs:
    name = project_dir.name

    files = {p.name for p in project_dir.iterdir() if p.is_file()}

    if "kustomization.yaml" not in files:
        errors.append(f"{project_dir}: missing required file 'kustomization.yaml'")
        continue

    if "namespace.yaml" not in files:
        errors.append(f"{project_dir}: missing required file 'namespace.yaml'")

    # Profile detection
    if "deployment.yaml" in files:
        profile = "app"
    elif "middlewares.yaml" in files:
        profile = "gateway"
    else:
        profile = "generic"

    # Common docs / prereqs
    has_external_doc = (project_dir / "EXTERNAL-PREREQUISITES.md").exists()

    if profile == "app":
        if "service.yaml" not in files:
            errors.append(f"{project_dir}: app profile requires service.yaml")

        if "ingress.yaml" in files and "service.yaml" not in files:
            errors.append(f"{project_dir}: ingress.yaml present but service.yaml missing")

        if not has_any(project_dir, ["quotas.yaml", "quota.yaml", "resourcequota.yaml"]):
            warnings.append(f"{project_dir}: recommended quota file missing")

        if not has_any(project_dir, ["limits.yaml", "limitrange.yaml"]):
            warnings.append(f"{project_dir}: recommended limits file missing")

        if not has_any(project_dir, [
            "networkpolicy-deny-all.yaml",
            "networkpolicy-default-deny.yaml",
            "networkpolicy-deny.yaml",
            "networkpolicy.yaml",
        ]):
            warnings.append(f"{project_dir}: recommended deny-all network policy file missing")

        # only truly external marker we have confirmed so far
        content_concat = ""
        for y in project_dir.glob("*.y*ml"):
            try:
                content_concat += y.read_text(encoding="utf-8", errors="ignore") + "\n"
            except Exception as exc:
                errors.append(f"{project_dir}: failed reading {y.name}: {exc}")

        if ("imagePullSecrets" in content_concat or "imagePullSecret" in content_concat) and not has_external_doc:
            warnings.append(
                f"{project_dir}: image pull secret usage detected but EXTERNAL-PREREQUISITES.md is missing"
            )

    elif profile == "gateway":
        if "middlewares.yaml" not in files:
            errors.append(f"{project_dir}: gateway profile requires middlewares.yaml")

        if not has_external_doc:
            warnings.append(
                f"{project_dir}: gateway profile should document Traefik/CRD prerequisites in EXTERNAL-PREREQUISITES.md"
            )

    else:
        warnings.append(
            f"{project_dir}: profile not recognized clearly (neither app nor gateway); review structure manually"
        )

print("Project structure check summary")
print(f" - template present: {'yes' if TEMPLATE_DIR.exists() else 'no'}")
print(f" - tracked project dirs checked: {len(project_dirs)}")

if warnings:
    print("\nWarnings:")
    for w in warnings:
        print(f" - {w}")

if errors:
    print("\nErrors:", file=sys.stderr)
    for e in errors:
        print(f" - {e}", file=sys.stderr)
    sys.exit(1)

print("\nOK: project structure validation passed.")
