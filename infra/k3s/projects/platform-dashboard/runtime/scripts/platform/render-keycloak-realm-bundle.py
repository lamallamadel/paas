#!/usr/bin/env python3
"""
Render platform-shared artifacts to provision a project Keycloak realm.

Outputs into the provided output directory:
- keycloak-realm-configmap-<project>.yaml
- keycloak-realm-job-<project>.yaml
"""
import json
import subprocess
import sys
from pathlib import Path

try:
    import yaml
except Exception as e:
    print(f"Missing dependency: {e}", file=sys.stderr)
    sys.exit(2)

if len(sys.argv) != 3:
    print("usage: render-keycloak-realm-bundle.py <project.yaml> <output-dir>", file=sys.stderr)
    sys.exit(2)

project_path = Path(sys.argv[1]).resolve()
out_dir = Path(sys.argv[2]).resolve()

# Use script directory for reliable relative pathing
script_dir = Path(__file__).resolve().parent

project = yaml.safe_load(project_path.read_text())
project_name = project["name"]
kc = (project.get("services") or {}).get("keycloak") or {}

if kc.get("mode", "none") == "none":
    sys.exit(0)

realm_cfg = kc.get("realm") or {}
realm_name = realm_cfg.get("name", project_name)
shared = kc.get("shared") or {}
secret_name = shared.get("secretName", f"{project_name}-keycloak-credentials")

out_dir.mkdir(parents=True, exist_ok=True)

render_realm = script_dir / "render-realm-json.py"
realm_json = subprocess.check_output(
    [sys.executable, str(render_realm), str(project_path)],
    text=True,
)

realm_doc = json.loads(realm_json)
clients = realm_doc.get("clients") or []

confidential_envs = []
sed_lines = []
for c in clients:
    secret_placeholder = c.get("secret")
    if not secret_placeholder:
        continue
    env_name = secret_placeholder.strip("_")
    confidential_envs.append({
        "name": env_name,
        "valueFrom": {
            "secretKeyRef": {
                "name": secret_name,
                "key": env_name,
            }
        },
    })
    sed_lines.append(f'-e "s|{secret_placeholder}|${env_name}|g"')

render_cmd = " \\\n                ".join(
    ["sed"] + sed_lines + ["/config/realm.json > \"$RENDERED_REALM\""]
) if sed_lines else 'cp /config/realm.json "$RENDERED_REALM"'

configmap = {
    "apiVersion": "v1",
    "kind": "ConfigMap",
    "metadata": {
        "name": f"realm-{realm_name}-config",
        "namespace": "platform-shared",
    },
    "data": {
        "realm.json": json.dumps(realm_doc, indent=2),
    },
}

job = {
    "apiVersion": "batch/v1",
    "kind": "Job",
    "metadata": {
        "name": f"provision-realm-{realm_name}",
        "namespace": "platform-shared",
    },
    "spec": {
        "backoffLimit": 3,
        "template": {
            "spec": {
                "restartPolicy": "OnFailure",
                "containers": [{
                    "name": "provision",
                    "image": "quay.io/keycloak/keycloak:26.1.4",
                    "command": ["/bin/sh", "-c", f"""set -e
KCADM=/opt/keycloak/bin/kcadm.sh
KCADM_CONFIG=/tmp/kcadm.config
RENDERED_REALM=/tmp/{realm_name}.rendered.json

echo "== wait keycloak =="
until "$KCADM" config credentials \\
  --config "$KCADM_CONFIG" \\
  --server http://auth:8080 \\
  --realm master \\
  --user "$KEYCLOAK_ADMIN" \\
  --password "$KEYCLOAK_ADMIN_PASSWORD" >/dev/null 2>&1; do
  sleep 2
done

echo "== login admin =="
"$KCADM" config credentials \\
  --config "$KCADM_CONFIG" \\
  --server http://auth:8080 \\
  --realm master \\
  --user "$KEYCLOAK_ADMIN" \\
  --password "$KEYCLOAK_ADMIN_PASSWORD"

echo "== render realm template =="
{render_cmd}

echo "== check realm =="
if "$KCADM" get realms/{realm_name} --config "$KCADM_CONFIG" >/dev/null 2>&1; then
  echo "realm exists -> partialImport (overwrite)"
  "$KCADM" create partialImport -r {realm_name} \\
    --config "$KCADM_CONFIG" \\
    -s ifResourceExists=OVERWRITE \\
    -f "$RENDERED_REALM"
else
  echo "create realm"
  "$KCADM" create realms --config "$KCADM_CONFIG" -f "$RENDERED_REALM"
fi
"""],
                    "env": [
                        {
                            "name": "HOME",
                            "value": "/tmp",
                        },
                        {
                            "name": "KEYCLOAK_ADMIN",
                            "valueFrom": {"secretKeyRef": {"name": "auth-secret", "key": "KEYCLOAK_ADMIN"}},
                        },
                        {
                            "name": "KEYCLOAK_ADMIN_PASSWORD",
                            "valueFrom": {"secretKeyRef": {"name": "auth-secret", "key": "KEYCLOAK_ADMIN_PASSWORD"}},
                        },
                        *confidential_envs,
                    ],
                    "volumeMounts": [{
                        "name": "realm-config",
                        "mountPath": "/config",
                    }],
                }],
                "volumes": [{
                    "name": "realm-config",
                    "configMap": {"name": f"realm-{realm_name}-config"},
                }],
            }
        }
    }
}

(out_dir / f"keycloak-realm-configmap-{project_name}.yaml").write_text(yaml.safe_dump(configmap, sort_keys=False))
(out_dir / f"keycloak-realm-job-{project_name}.yaml").write_text(yaml.safe_dump(job, sort_keys=False))

print(f"- keycloak-realm-configmap-{project_name}.yaml")
print(f"- keycloak-realm-job-{project_name}.yaml")
