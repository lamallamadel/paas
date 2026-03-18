#!/usr/bin/env python3
import subprocess
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 3:
    print("usage: render-app-bundle.py <app.yaml> <output-dir>", file=sys.stderr)
    sys.exit(2)

app_path = Path(sys.argv[1]).resolve()
out_dir = Path(sys.argv[2]).resolve()

root = Path(__file__).resolve().parents[2]
deployment_renderer = root / "scripts" / "platform" / "render-app-deployment.py"
service_renderer = root / "scripts" / "platform" / "render-app-service.py"
ingress_renderer = root / "scripts" / "platform" / "render-app-ingress.py"
kustomization_renderer = root / "scripts" / "platform" / "render-app-kustomization.py"
pvc_renderer = root / "scripts" / "platform" / "render-app-pvc.py"

app = yaml.safe_load(app_path.read_text())
out_dir.mkdir(parents=True, exist_ok=True)

def run_renderer(script: Path) -> str:
    res = subprocess.run(
        [sys.executable, str(script), str(app_path)],
        check=True,
        capture_output=True,
        text=True,
    )
    return res.stdout

(out_dir / "deployment.yaml").write_text(run_renderer(deployment_renderer))
(out_dir / "service.yaml").write_text(run_renderer(service_renderer))

if app.get("pvcMounts"):
    (out_dir / "pvc.yaml").write_text(run_renderer(pvc_renderer))

if "ingress" in app:
    ingress_out = run_renderer(ingress_renderer)
    if not ingress_out.lstrip().startswith("# no ingress defined"):
        (out_dir / "ingress.yaml").write_text(ingress_out)

(out_dir / "kustomization.yaml").write_text(run_renderer(kustomization_renderer))

print(f"rendered bundle: {out_dir}")
for name in ["deployment.yaml", "service.yaml", "ingress.yaml", "pvc.yaml", "kustomization.yaml"]:
    p = out_dir / name
    if p.exists():
        print(f"- {p.name}")
