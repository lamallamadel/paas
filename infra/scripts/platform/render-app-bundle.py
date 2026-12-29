#!/usr/bin/env python3
import subprocess
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

skip_ns_resources = "--skip-namespace-resources" in sys.argv
positional = [a for a in sys.argv[1:] if a != "--skip-namespace-resources"]

if len(positional) != 2:
    print("usage: render-app-bundle.py <app.yaml> <output-dir> [--skip-namespace-resources]", file=sys.stderr)
    sys.exit(2)

app_path = Path(positional[0]).resolve()
out_dir = Path(positional[1]).resolve()

root = Path(__file__).resolve().parents[2]

renderers = {
    "namespace.yaml": root / "scripts" / "platform" / "render-app-namespace.py",
    "resourcequota.yaml": root / "scripts" / "platform" / "render-app-resourcequota.py",
    "limitrange.yaml": root / "scripts" / "platform" / "render-app-limitrange.py",
    "networkpolicies.yaml": root / "scripts" / "platform" / "render-app-networkpolicies.py",
    "configmap.yaml": root / "scripts" / "platform" / "render-app-configmap.py",
    "serviceaccount.yaml": root / "scripts" / "platform" / "render-app-serviceaccount.py",
    "deployment.yaml": root / "scripts" / "platform" / "render-app-deployment.py",
    "service.yaml": root / "scripts" / "platform" / "render-app-service.py",
    "ingress.yaml": root / "scripts" / "platform" / "render-app-ingress.py",
    "traffic.yaml": root / "scripts" / "platform" / "render-app-traffic.py",
    "backup.yaml": root / "scripts" / "platform" / "render-app-backup.py",
    "pvc.yaml": root / "scripts" / "platform" / "render-app-pvc.py",
    "kustomization.yaml": root / "scripts" / "platform" / "render-app-kustomization.py",
}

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

def write_if_real(filename: str, content: str):
    if not content.lstrip().startswith("# no "):
        (out_dir / filename).write_text(content)

if not skip_ns_resources:
    write_if_real("namespace.yaml", run_renderer(renderers["namespace.yaml"]))
    write_if_real("resourcequota.yaml", run_renderer(renderers["resourcequota.yaml"]))
    write_if_real("limitrange.yaml", run_renderer(renderers["limitrange.yaml"]))

    network_out = run_renderer(renderers["networkpolicies.yaml"])
    if not network_out.lstrip().startswith("# no "):
        docs = list(yaml.safe_load_all(network_out))
        mapping = {
            "deny-all": "networkpolicy-deny-all.yaml",
            "allow-dns-egress": "networkpolicy-allow-dns.yaml",
            "allow-ingress-from-traefik": "networkpolicy-allow-from-traefik.yaml",
        }
        for doc in docs:
            if not doc:
                continue
            name = doc["metadata"]["name"]
            target = mapping.get(name)
            if target:
                (out_dir / target).write_text(yaml.safe_dump(doc, sort_keys=False))

configmap_out = run_renderer(renderers["configmap.yaml"])
write_if_real("configmap.yaml", configmap_out)

serviceaccount_out = run_renderer(renderers["serviceaccount.yaml"])
write_if_real("serviceaccount.yaml", serviceaccount_out)

(out_dir / "deployment.yaml").write_text(run_renderer(renderers["deployment.yaml"]))
(out_dir / "service.yaml").write_text(run_renderer(renderers["service.yaml"]))

pvc_out = run_renderer(renderers["pvc.yaml"])
if not pvc_out.lstrip().startswith("# no "):
    for doc in yaml.safe_load_all(pvc_out):
        if not doc:
            continue
        claim_name = doc["metadata"]["name"]
        suffix = claim_name
        prefix = f'{app["name"]}-'
        if suffix.startswith(prefix):
            suffix = suffix[len(prefix):]
        target = f"pvc-{suffix}.yaml"
        (out_dir / target).write_text(yaml.safe_dump(doc, sort_keys=False))

ingress_out = run_renderer(renderers["ingress.yaml"])
write_if_real("ingress.yaml", ingress_out)

# Bundles are rendered in the same folder again: what the contract no longer asks for must go.
extras = []
for filename in ("traffic.yaml", "backup.yaml"):
    (out_dir / filename).unlink(missing_ok=True)
    write_if_real(filename, run_renderer(renderers[filename]))
    if (out_dir / filename).exists():
        extras.append(filename)

if skip_ns_resources:
    # Build kustomization for app-only resources (no namespace/quota/limits/netpol)
    resources = []
    if app.get("pvcMounts"):
        for pvc in app["pvcMounts"]:
            claim_name = pvc["claimName"]
            suffix = claim_name
            prefix = f'{app["name"]}-'
            if suffix.startswith(prefix):
                suffix = suffix[len(prefix):]
            resources.append(f"pvc-{suffix}.yaml")
    if app.get("configMapName"):
        resources.append("configmap.yaml")
    if app.get("serviceAccountName"):
        resources.append("serviceaccount.yaml")
    resources.extend(["deployment.yaml", "service.yaml"])
    if app.get("ingress"):
        resources.append("ingress.yaml")
    resources.extend(extras)

    kust_doc = {
        "apiVersion": "kustomize.config.k8s.io/v1beta1",
        "kind": "Kustomization",
        "resources": resources,
    }
    (out_dir / "kustomization.yaml").write_text(yaml.safe_dump(kust_doc, sort_keys=False))
else:
    kust_doc = yaml.safe_load(run_renderer(renderers["kustomization.yaml"]))
    kust_doc["resources"].extend(extras)
    (out_dir / "kustomization.yaml").write_text(yaml.safe_dump(kust_doc, sort_keys=False))

print(f"rendered bundle: {out_dir}")
for p in sorted(out_dir.glob("*.yaml")):
    print(f"- {p.name}")
