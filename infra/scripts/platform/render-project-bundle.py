#!/usr/bin/env python3
"""
Render a complete project bundle from a project.yaml contract.

Generates:
1. namespace.yaml
2. resourcequota.yaml
3. limitrange.yaml
4. networkpolicy-*.yaml
5. Service manifests (postgres, redis, s3, nats)
6. Per-app manifests (via render-app-bundle.py --skip-namespace-resources)
7. Keycloak realm
8. kustomization.yaml
"""
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

from contract_guardrails import POD_SECURITY_LABELS

if len(sys.argv) != 3:
    print("usage: render-project-bundle.py <project.yaml> <output-dir>", file=sys.stderr)
    sys.exit(2)

project_path = Path(sys.argv[1]).resolve()
out_dir = Path(sys.argv[2]).resolve()

# Repository root (parents[3] because script is in infra/scripts/platform/)
root = Path(__file__).resolve().parents[3]

project = yaml.safe_load(project_path.read_text())
project_name = project["name"]
scope = project.get("scope", "project")
ns_override = (project.get("namespace") or {}).get("name")
namespace = ns_override or (f"platform-{project_name}" if scope == "platform" else f"project-{project_name}")

out_dir.mkdir(parents=True, exist_ok=True)

rendered_files = []


def write_yaml(filename: str, doc: dict) -> None:
    (out_dir / filename).write_text(yaml.safe_dump(doc, sort_keys=False))
    rendered_files.append(filename)


# ── 1. namespace.yaml ──────────────────────────────────────────────────
ns_labels = {
    "platform.scope": scope,
}
if scope == "project":
    ns_labels["project.name"] = project_name
else:
    ns_labels["app.kubernetes.io/part-of"] = project_name

extra_labels = (project.get("namespace") or {}).get("labels") or {}
ns_labels.update(extra_labels)
ns_labels.update(POD_SECURITY_LABELS)

write_yaml("namespace.yaml", {
    "apiVersion": "v1",
    "kind": "Namespace",
    "metadata": {
        "name": namespace,
        "labels": ns_labels,
    },
})


# ── 2. resourcequota.yaml ─────────────────────────────────────────────
quotas = project.get("quotas") or {
    "requests.cpu": "2",
    "requests.memory": "4Gi",
    "limits.cpu": "4",
    "limits.memory": "8Gi",
    "pods": "20",
    "services": "10",
    "persistentvolumeclaims": "5",
}

write_yaml("resourcequota.yaml", {
    "apiVersion": "v1",
    "kind": "ResourceQuota",
    "metadata": {
        "name": f"{project_name}-quota",
        "namespace": namespace,
    },
    "spec": {"hard": quotas},
})


# ── 3. limitrange.yaml ────────────────────────────────────────────────
limits = project.get("limits") or {
    "defaultRequest": {"cpu": "100m", "memory": "128Mi"},
    "default": {"cpu": "500m", "memory": "512Mi"},
}

write_yaml("limitrange.yaml", {
    "apiVersion": "v1",
    "kind": "LimitRange",
    "metadata": {
        "name": f"{project_name}-limits",
        "namespace": namespace,
    },
    "spec": {
        "limits": [{"type": "Container", **limits}],
    },
})


# ── 4. networkpolicy-*.yaml ───────────────────────────────────────────
netpol = project.get("networkPolicies") or {}
deny_all = netpol.get("denyAll", True)
allow_dns = netpol.get("allowDns", True)
allow_traefik = netpol.get("allowFromTraefik", True)

if deny_all:
    write_yaml("networkpolicy-deny-all.yaml", {
        "apiVersion": "networking.k8s.io/v1",
        "kind": "NetworkPolicy",
        "metadata": {"name": "deny-all", "namespace": namespace},
        "spec": {
            "podSelector": {},
            "policyTypes": ["Ingress", "Egress"],
        },
    })

if allow_dns:
    write_yaml("networkpolicy-allow-dns.yaml", {
        "apiVersion": "networking.k8s.io/v1",
        "kind": "NetworkPolicy",
        "metadata": {"name": "allow-dns-egress", "namespace": namespace},
        "spec": {
            "podSelector": {},
            "policyTypes": ["Egress"],
            "egress": [{
                "to": [{"namespaceSelector": {}}],
                "ports": [
                    {"protocol": "UDP", "port": 53},
                    {"protocol": "TCP", "port": 53},
                ],
            }],
        },
    })

# Determine if any app has ingress (for traefik policy)
apps = project.get("apps") or []
app_ingress_configs = []

for app_def in apps:
    if not isinstance(app_def, dict):
        continue
    if "ref" in app_def:
        ref_path = (root / app_def["ref"]).resolve()
        if ref_path.exists():
            app_data = yaml.safe_load(ref_path.read_text())
            if app_data.get("ingress"):
                app_ingress_configs.append(app_data)
    elif app_def.get("ingress"):
        app_ingress_configs.append(app_def)

has_ingress = len(app_ingress_configs) > 0

if allow_traefik and has_ingress:
    # Collect all app names with ingress + their service ports for the allow-from-traefik policy
    ingress_rules = []
    for app in app_ingress_configs:
        svc = app.get("service") or {}
        svc_ports = svc.get("ports") or []
        if "port" in svc:
            svc_port = svc["port"]
        elif svc_ports:
            svc_port = svc_ports[0]["port"]
        else:
            svc_port = app.get("port", 80)
        ingress_rules.append({
            "from": [{
                "namespaceSelector": {
                    "matchLabels": {"kubernetes.io/metadata.name": "kube-system"},
                },
                "podSelector": {
                    "matchLabels": {"app.kubernetes.io/name": "traefik"},
                },
            }],
            "ports": [{"protocol": "TCP", "port": svc_port}],
        })

    if ingress_rules:
        write_yaml("networkpolicy-allow-from-traefik.yaml", {
            "apiVersion": "networking.k8s.io/v1",
            "kind": "NetworkPolicy",
            "metadata": {"name": "allow-ingress-from-traefik", "namespace": namespace},
            "spec": {
                "podSelector": {},
                "policyTypes": ["Ingress"],
                "ingress": ingress_rules,
            },
        })


# ── 5. Service manifests ──────────────────────────────────────────────
service_renderers = {
    "postgres": Path(__file__).resolve().parent / "renderers" / "render-service-postgres.py",
    "redis": Path(__file__).resolve().parent / "renderers" / "render-service-redis.py",
    "s3": Path(__file__).resolve().parent / "renderers" / "render-service-s3.py",
    "nats": Path(__file__).resolve().parent / "renderers" / "render-service-nats.py",
}

services_cfg = project.get("services") or {}
for svc_name, renderer_path in service_renderers.items():
    svc_cfg = services_cfg.get(svc_name) or {}
    if svc_cfg.get("mode", "none") == "none":
        continue
    result = subprocess.run(
        [sys.executable, str(renderer_path), str(project_path), str(out_dir)],
        capture_output=True, text=True, check=False,
    )
    if result.returncode != 0:
        print(f"ERROR rendering {svc_name}: {result.stderr}", file=sys.stderr)
        sys.exit(1)
    # Collect rendered files from the service renderer
    for line in result.stdout.strip().splitlines():
        fname = line.lstrip("- ").strip()
        if fname and (out_dir / fname).exists():
            rendered_files.append(fname)


# A dedicated service only talks to its own project. The shared ones stay closed: they
# also hold the data of the platform, and projects have no account of their own there.
SERVICE_PORTS = {"postgres": 5432, "redis": 6379, "nats": 4222}
for svc_name, port in SERVICE_PORTS.items():
    if (services_cfg.get(svc_name) or {}).get("mode") != "dedicated":
        continue
    pods = {"matchLabels": {"app.kubernetes.io/name": svc_name, "app.kubernetes.io/part-of": project_name}}
    ports = [{"protocol": "TCP", "port": port}]
    for direction, spec in (
        ("ingress", {"podSelector": pods, "policyTypes": ["Ingress"],
                     "ingress": [{"from": [{"podSelector": {}}], "ports": ports}]}),
        ("egress", {"podSelector": {}, "policyTypes": ["Egress"],
                    "egress": [{"to": [{"podSelector": pods}], "ports": ports}]}),
    ):
        write_yaml(f"networkpolicy-allow-{svc_name}-{direction}.yaml", {
            "apiVersion": "networking.k8s.io/v1",
            "kind": "NetworkPolicy",
            "metadata": {"name": f"allow-{svc_name}-{direction}", "namespace": namespace},
            "spec": spec,
        })


# ── 6. Per-app rendering ──────────────────────────────────────────────
app_bundler = Path(__file__).resolve().parent / "render-app-bundle.py"

for app_def in apps:
    if not isinstance(app_def, dict):
        continue

    # External ref
    if "ref" in app_def:
        ref_path = (root / app_def["ref"]).resolve()
        if not ref_path.exists():
            print(f"ERROR: referenced contract not found: {app_def['ref']}", file=sys.stderr)
            sys.exit(1)
        # Render app into a subdirectory
        app_data = yaml.safe_load(ref_path.read_text())
        app_name = app_data["name"]
        app_namespace = app_data.get("namespace")
        if app_namespace != namespace:
            print(
                f"ERROR: referenced app {app_name} namespace mismatch: "
                f"{app_namespace} != {namespace}",
                file=sys.stderr,
            )
            sys.exit(1)

        app_out = out_dir / app_name
        result = subprocess.run(
            [sys.executable, str(app_bundler), str(ref_path), str(app_out),
             "--skip-namespace-resources"],
            capture_output=True, text=True, check=False,
        )
        if result.returncode != 0:
            print(f"ERROR rendering app {app_name}: {result.stderr}", file=sys.stderr)
            sys.exit(1)
        rendered_files.append(app_name)
        continue

    # Inline app definition — write a temp contract with project-level overrides
    app_name = app_def.get("name")
    if not app_name:
        continue

    full_app = dict(app_def)
    full_app["namespace"] = namespace
    full_app["scope"] = scope
    full_app.setdefault("partOf", project_name)

    with tempfile.NamedTemporaryFile(
        mode="w", suffix=".app.yaml", delete=False,
    ) as tmp:
        yaml.safe_dump(full_app, tmp, sort_keys=False)
        tmp_path = tmp.name

    app_out = out_dir / app_name
    result = subprocess.run(
        [sys.executable, str(app_bundler), tmp_path, str(app_out),
         "--skip-namespace-resources"],
        capture_output=True, text=True, check=False,
    )

    Path(tmp_path).unlink(missing_ok=True)

    if result.returncode != 0:
        print(f"ERROR rendering app {app_name}: {result.stderr}", file=sys.stderr)
        sys.exit(1)
    rendered_files.append(app_name)


# ── 7. Shared Keycloak realm provisioning artifacts ───────────────────
kc_cfg = services_cfg.get("keycloak") or {}
if kc_cfg.get("mode", "none") != "none":
    kc_renderer = Path(__file__).resolve().parent / "render-keycloak-realm-bundle.py"
    kc_out = out_dir / "_platform_shared_keycloak"
    result = subprocess.run(
        [sys.executable, str(kc_renderer), str(project_path), str(kc_out)],
        capture_output=True, text=True, check=False,
    )
    if result.returncode != 0:
        print(f"ERROR rendering keycloak realm bundle: {result.stderr}", file=sys.stderr)
        sys.exit(1)
    for line in result.stdout.strip().splitlines():
        fname = line.lstrip("- ").strip()
        if fname and (kc_out / fname).exists():
            rendered_files.append(str(Path("_platform_shared_keycloak") / fname))

# ── 8. kustomization.yaml ─────────────────────────────────────────────
kustomization = {
    "apiVersion": "kustomize.config.k8s.io/v1beta1",
    "kind": "Kustomization",
    "resources": rendered_files,
}

(out_dir / "kustomization.yaml").write_text(yaml.safe_dump(kustomization, sort_keys=False))

print(f"rendered project bundle: {out_dir}")
for f in sorted(rendered_files):
    print(f"- {f}")
