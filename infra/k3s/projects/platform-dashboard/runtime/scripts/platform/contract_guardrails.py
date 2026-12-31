"""Security rules shared by the app and project contract validators.

The operations worker can create workloads in any namespace, so contracts must
not be able to choose a system namespace, mount node resources or take over the
address of a platform page such as the login page.
"""
import os
import re
from pathlib import Path

import yaml

PROJECT_NAMESPACE = re.compile(r"project-[a-z0-9]([a-z0-9-]*[a-z0-9])?")

# First-party contracts allowed outside project-* namespaces.
PLATFORM_APPS = {
    "paas-dashboard": "platform-dashboard",
    "paas-control-plane": "platform-dashboard",
    "paas-control-plane-operations-worker": "platform-dashboard",
    "paas-keycloak": "platform-shared",
    "redis": "platform-shared",
}
PLATFORM_PROJECTS = {"dashboard": "platform-dashboard"}

# Set on every namespace that we create. Kubernetes then refuses privileged pods
# itself. The stricter "restricted" level would block image builds, which run as root.
POD_SECURITY_LABELS = {"pod-security.kubernetes.io/enforce": "baseline"}

HOST = re.compile(r"(?=.{1,253}\Z)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+")

# Domain of the environment, see infra/environments.
DOMAIN = os.environ.get("PAAS_DOMAIN") or "dev.local"

# Hosts of the platform (ADR-0006), with the only app that may use each of them.
# Their subdomains are reserved too: a page there could set cookies for the host.
RESERVED_HOSTS = {
    f"auth.{DOMAIN}": None,
    f"dashboard.{DOMAIN}": "paas-dashboard",
    f"grafana.{DOMAIN}": None,
    f"headlamp.{DOMAIN}": None,
    f"pgadmin.{DOMAIN}": None,
    f"redisinsight.{DOMAIN}": None,
}

ALLOWED_VOLUME_SOURCES = {"configMap", "emptyDir", "persistentVolumeClaim", "secret"}


# Holds the key of the backup storage, in the namespace of each project that has something to save.
BACKUP_SECRET = "paas-backup-storage"


# Holds the secrets typed in the dashboard, for all the apps of a namespace: control-plane/.../app_secrets.py.
APP_SECRETS = "paas-app-secrets"


def _uses(value, name):
    if isinstance(value, dict):
        return any(_uses(item, name) for item in value.values())
    if isinstance(value, list):
        return any(_uses(item, name) for item in value)
    return value == name


def _secret_errors(app, prefix=""):
    path = f"- {prefix or 'app: '}"
    messages = [f"{path}{BACKUP_SECRET} is reserved by the platform"] if _uses(app, BACKUP_SECRET) else []

    def own(item):
        reference = (item.get("valueFrom") or {}).get("secretKeyRef") if isinstance(item, dict) else None
        return (isinstance(reference, dict) and reference.get("name") == APP_SECRETS
                and str(reference.get("key")).startswith(f"{app.get('name')}."))

    env = app.get("env") if isinstance(app.get("env"), list) else []
    if _uses({**app, "env": [item for item in env if not own(item)]}, APP_SECRETS):
        messages.append(f"{path}{APP_SECRETS} only gives an app its own secrets, as variables")
    return messages


def _namespace_errors(name, namespace, platform_names, path):
    if not isinstance(namespace, str):
        return []  # reported by the JSON schema
    if PROJECT_NAMESPACE.fullmatch(namespace):
        return []
    if isinstance(name, str) and platform_names.get(name) == namespace:
        return []
    return [f"- {path}: {namespace!r} is not allowed, use a project-<name> namespace"]


def _volume_errors(app, prefix=""):
    volumes = app.get("extraVolumes")
    if not isinstance(volumes, list):
        return []
    messages = []
    for i, volume in enumerate(volumes):
        sources = set(volume) - {"name"} if isinstance(volume, dict) else set()
        if len(sources) != 1 or not sources <= ALLOWED_VOLUME_SOURCES:
            found = ", ".join(sorted(map(str, sources))) or "none"
            messages.append(
                f"- {prefix}extraVolumes.{i}: exactly one volume type among "
                f"{', '.join(sorted(ALLOWED_VOLUME_SOURCES))} is required (found: {found})")
    return messages


def _host_errors(app, namespace, prefix=""):
    ingress = app.get("ingress")
    host = ingress.get("host") if isinstance(ingress, dict) else None
    if not isinstance(host, str):
        return []  # reported by the JSON schema
    path = f"- {prefix}ingress.host"
    if not HOST.fullmatch(host):
        return [f"{path}: {host!r} is not a complete host name in lowercase, without wildcard"]
    if host == DOMAIN:
        return [f"{path}: {host} is reserved by the platform"]
    for reserved, owner in RESERVED_HOSTS.items():
        if host == reserved and owner and app.get("name") == owner and PLATFORM_APPS.get(owner) == namespace:
            return []
        if host == reserved or host.endswith(f".{reserved}"):
            return [f"{path}: {host} is reserved by the platform"]
    return []


GIT_REPO = re.compile(r"https://[a-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9_][A-Za-z0-9._-]*)+/?")
GIT_REF = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._/+-]{0,199}")
SOURCE_PATH = re.compile(r"[A-Za-z0-9._][A-Za-z0-9._/@+-]*")


def source_errors(app, prefix=""):
    """Where a build may read. Types and required fields are reported by the JSON schema."""
    source = app.get("source") if isinstance(app, dict) else None
    if not isinstance(source, dict) or source.get("type") != "git":
        return []
    path = f"- {prefix}source."
    messages = []

    def text(key):
        return source.get(key) if isinstance(source.get(key), str) else None

    repo, ref = text("repo"), text("ref")
    if repo is not None and not GIT_REPO.fullmatch(repo):
        messages.append(f"{path}repo: an https:// address without user name or password is required")
    if ref is not None and (not GIT_REF.fullmatch(ref) or ".." in ref):
        messages.append(f"{path}ref: {ref!r} is not a branch, a tag or a commit")
    for key in ("context", "dockerfile"):
        value = text(key)
        if value is not None and (not SOURCE_PATH.fullmatch(value) or ".." in value.split("/")):
            messages.append(f"{path}{key}: {value!r} is not a path inside the repository")
    minutes = source.get("timeoutMinutes", 20)
    if isinstance(minutes, bool) or not isinstance(minutes, int) or not 1 <= minutes <= 60:
        messages.append(f"{path}timeoutMinutes: a whole number from 1 to 60 is required")
    return messages


def app_errors(app):
    if not isinstance(app, dict):
        return []
    return (_namespace_errors(app.get("name"), app.get("namespace"), PLATFORM_APPS, "namespace")
            + _volume_errors(app)
            + _secret_errors(app)
            + source_errors(app)
            + _host_errors(app, app.get("namespace")))


def _reserved_label(key):
    domain = str(key).split("/", 1)[0] if "/" in str(key) else ""
    return (domain == "kubernetes.io" or domain.endswith(".kubernetes.io")
            or key in ("platform.scope", "project.name"))


def _ref_errors(ref, repo_root: Path, path):
    if not isinstance(ref, str):
        return []
    target = (repo_root / ref).resolve()
    if not target.is_relative_to(repo_root.resolve()):
        return [f"- {path}.ref: must stay inside the repository: {ref}"]
    if not target.is_file():
        return []  # reported by the renderer
    try:
        app = yaml.safe_load(target.read_text())
    except (OSError, UnicodeDecodeError, yaml.YAMLError):
        return [f"- {path}.ref: cannot be read as YAML: {ref}"]
    return [f"- {path}.ref ({ref}): {message[2:]}" for message in app_errors(app)]


def project_errors(project, repo_root: Path):
    if not isinstance(project, dict):
        return []
    name = project.get("name")
    config = project.get("namespace")
    config = config if isinstance(config, dict) else {}
    prefix = "platform" if project.get("scope") == "platform" else "project"
    namespace = config.get("name") or f"{prefix}-{name}"

    messages = _namespace_errors(name, namespace, PLATFORM_PROJECTS, "namespace")
    labels = config.get("labels")
    for key in labels if isinstance(labels, dict) else ():
        if _reserved_label(key):
            messages.append(f"- namespace.labels: {key} is reserved by the platform")

    apps = project.get("apps")
    for i, app in enumerate(apps if isinstance(apps, list) else ()):
        if not isinstance(app, dict):
            continue
        if "ref" in app:
            messages += _ref_errors(app["ref"], repo_root, f"apps.{i}")
        else:
            messages += _volume_errors(app, f"apps.{i}.")
            messages += _secret_errors(app, f"apps.{i}: ")
            messages += source_errors(app, f"apps.{i}.")
            messages += _host_errors(app, namespace, f"apps.{i}.")
    return messages
