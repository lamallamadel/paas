#!/usr/bin/env python3
"""Services that an app needs: what it asks for, what they provide, and what is missing.

An app declares a need in its contract, with the names that its code reads:

    requires:
      - service: postgres
        variables: {DB_HOST: host, DB_PASSWORD: password, PGSSLMODE: custom}

"custom" is for a value that the platform cannot know: it is written in env. Without variables,
the app receives the usual names, such as DATABASE_URL. attachedServices is the older form.
The values themselves are never read here, only the names of the keys that hold them.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any, Callable, Iterator

import yaml

CONFIG, SECRET, TEXT, CUSTOM = "ConfigMap", "Secret", "text", "custom"

# What each service provides: where it is, and its usual name.
VALUES: dict[str, dict[str, tuple[str, str]]] = {
    "postgres": {
        "url": (SECRET, "DATABASE_URL"),
        "host": (CONFIG, "POSTGRES_HOST"),
        "port": (CONFIG, "POSTGRES_PORT"),
        "database": (SECRET, "POSTGRES_DB"),
        "user": (SECRET, "POSTGRES_USER"),
        "password": (SECRET, "POSTGRES_PASSWORD"),
    },
    "redis": {"url": (CONFIG, "REDIS_URL"), "host": (CONFIG, "REDIS_HOST"), "port": (CONFIG, "REDIS_PORT")},
    "nats": {"url": (CONFIG, "NATS_URL"), "host": (CONFIG, "NATS_HOST"), "port": (CONFIG, "NATS_PORT")},
    "s3": {
        "endpoint": (CONFIG, "S3_ENDPOINT"),
        "region": (CONFIG, "S3_REGION"),
        "bucket": (CONFIG, "S3_BUCKET"),
        "accessKey": (SECRET, "S3_ACCESS_KEY"),
        "secretKey": (SECRET, "S3_SECRET_KEY"),
    },
    "keycloak": {
        "url": (TEXT, "KEYCLOAK_URL"),
        "realm": (TEXT, "KEYCLOAK_REALM"),
        "issuer": (TEXT, "KEYCLOAK_ISSUER"),
        "clientId": (TEXT, "KEYCLOAK_CLIENT_ID"),
        "clientSecret": (SECRET, "KEYCLOAK_CLIENT_SECRET"),
    },
}
KEYCLOAK_URL = "http://auth.platform-shared.svc.cluster.local:8080"

Keys = Callable[[str, str], "set[str] | None"]


def _dicts(value: Any) -> list[dict[str, Any]]:
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def owner(app: dict[str, Any]) -> str:
    """The project that owns the services. Contracts written by the dashboard have no partOf."""
    return app.get("partOf") or str(app.get("namespace", "")).removeprefix("project-")


def connected_services(app: dict[str, Any]) -> list[str]:
    entries = _dicts(app.get("requires")) + _dicts(app.get("attachedServices"))
    return list(dict.fromkeys(str(entry["service"]) for entry in entries if entry.get("service")))


def usual_names(service: str) -> dict[str, str]:
    return {key: value for value, (_, key) in VALUES[service].items()}


def needs(app: dict[str, Any]) -> Iterator[tuple[str, dict[str, str]]]:
    """Each service with its variables, {name: value of the service}."""
    declared = {entry.get("service"): entry for entry in _dicts(app.get("requires"))}
    for service in connected_services(app):
        if service in VALUES:
            yield service, (declared.get(service) or {}).get("variables") or usual_names(service)


def object_name(app: dict[str, Any], service: str, kind: str) -> str:
    if kind == CONFIG:
        return f"{owner(app)}-{service}-config"
    for entry in _dicts(app.get("attachedServices")):
        if entry.get("service") == service and (entry.get("params") or {}).get("secretName"):
            return entry["params"]["secretName"]
    if service == "keycloak" and app.get("name") == "paas-dashboard":
        return "paas-dashboard-auth-secret"
    return f"{owner(app)}-{'db' if service == 'postgres' else service}-credentials"


def _keycloak(app: dict[str, Any]) -> dict[str, str]:
    auth = app.get("auth") or {}
    realm = auth.get("realm", owner(app))
    return {"url": KEYCLOAK_URL, "realm": realm, "issuer": f"{KEYCLOAK_URL}/realms/{realm}",
            "clientId": auth.get("clientId", app.get("name"))}


def variable(app: dict[str, Any], service: str, name: str, value: str) -> dict[str, Any]:
    kind, key = VALUES[service][value]
    if kind == TEXT:
        return {"name": name, "value": _keycloak(app)[value]}
    reference = "configMapKeyRef" if kind == CONFIG else "secretKeyRef"
    return {"name": name, "valueFrom": {reference: {"name": object_name(app, service, kind), "key": key}}}


def container_env(app: dict[str, Any]) -> list[dict[str, Any]]:
    """Variables of the container. The ones that the app sets itself win over the usual names."""
    env: dict[str, dict[str, Any]] = {}
    declared = {entry.get("service") for entry in _dicts(app.get("requires"))}
    for service, variables in needs(app):
        for name, value in variables.items():
            # The older form gets the rest from envFrom.
            if value != CUSTOM and (service in declared or VALUES[service][value][0] == TEXT):
                env[name] = variable(app, service, name, value)
    env.update({item["name"]: item for item in _dicts(app.get("env"))})
    return list(env.values())


def contract_errors(app: Any, prefix: str = "") -> list[str]:
    """Mistakes that the JSON schema cannot see."""
    if not isinstance(app, dict):
        return []
    messages, services, names = [], set(), {}
    own = {item.get("name") for item in _dicts(app.get("env"))}
    for i, entry in enumerate(_dicts(app.get("requires"))):
        path, service = f"- {prefix}requires.{i}", entry.get("service")
        if service in services:
            messages.append(f"{path}: {service} is already declared")
        services.add(service)
        variables = entry.get("variables")
        if service not in VALUES or not isinstance(variables, dict):
            continue  # reported by the JSON schema
        for name, value in variables.items():
            if value != CUSTOM and value not in VALUES[service]:
                choices = ", ".join([*VALUES[service], CUSTOM])
                messages.append(f"{path}.variables.{name}: {service} does not provide {value!r}, use one of: {choices}")
            if name in names:
                messages.append(f"{path}.variables.{name}: already provided by {names[name]}")
            elif value != CUSTOM and name in own:
                messages.append(f"{path}.variables.{name}: also set in env, keep only one of them")
            names[name] = service
    return messages


def problems(app: dict[str, Any], services: dict[str, Any] | None, keys: Keys | None) -> list[dict[str, str]]:
    """What the app needs and does not have. Unknown services or keys (None) are not checked."""
    found: list[dict[str, str]] = []
    known: dict[tuple[str, str], set[str]] = {}
    own = {item.get("name"): item for item in _dicts(app.get("env"))}
    for service, variables in needs(app):
        if services is not None and ((services.get(service) or {}).get("mode") or "none") == "none":
            found.append({"service": service, "reason": "service"})
            continue
        for name, value in variables.items():
            if value == CUSTOM:
                item = own.get(name) or {}
                if not (item.get("value") or item.get("valueFrom") or (app.get("configMapData") or {}).get(name)):
                    found.append({"service": service, "reason": "custom", "variable": name})
                continue
            kind, key = VALUES[service][value]
            if kind == TEXT or keys is None:
                continue
            source = (kind, object_name(app, service, kind))
            if source not in known:
                known[source] = keys(*source) or set()
            if key not in known[source]:
                found.append({"service": service, "reason": "value", "variable": name,
                              "source": " ".join(source), "key": key})
    return found


def problem_text(app_name: str, problem: dict[str, str]) -> str:
    service = problem["service"]
    if problem["reason"] == "service":
        return f"{app_name} needs {service}, which its project does not have: add the service to the project"
    if problem["reason"] == "custom":
        return f"{app_name} needs a value for {problem['variable']}: write it in env"
    return (f"{app_name} needs {problem['variable']} from {service}: "
            f"{problem['key']} is not in {problem['source']}. Deploy the project to create the service")


# ── Detection ─────────────────────────────────────────────────────────
NAMES = {
    "postgres": r"DATABASE_URL|DB_(HOST|PORT|NAME|DATABASE|USER|USERNAME|PASS|PASSWORD|URL)"
                r"|PG(HOST|PORT|DATABASE|USER|PASSWORD|SSLMODE)|POSTGRES(QL)?_.+|SPRING_DATASOURCE_(URL|USERNAME|PASSWORD)",
    "redis": r"REDIS_?(URL|URI|HOST|PORT)",
    "nats": r"NATS_(URL|URI|HOST|PORT|SERVERS?)",
    "s3": r"S3_(ENDPOINT|ENDPOINT_URL|REGION|BUCKET|BUCKET_NAME|ACCESS_KEY(_ID)?|SECRET(_ACCESS)?_KEY)"
          r"|AWS_(ACCESS_KEY_ID|SECRET_ACCESS_KEY|ENDPOINT_URL(_S3)?)",
    "keycloak": r"(KEYCLOAK|OIDC)_(URL|REALM|ISSUER|CLIENT_ID|CLIENT_SECRET)",
}
# From the most precise to the vaguest.
EXPECTED = [(re.compile(pattern), value) for pattern, value in (
    (r"CLIENT_SECRET$", "clientSecret"), (r"CLIENT_ID$", "clientId"), (r"ISSUER$", "issuer"), (r"REALM$", "realm"),
    (r"SECRET(_ACCESS)?_KEY$", "secretKey"), (r"ACCESS_KEY(_ID)?$", "accessKey"), (r"BUCKET(_NAME)?$", "bucket"),
    (r"REGION$", "region"), (r"ENDPOINT(_URL)?(_S3)?$", "endpoint"),
    (r"PASS(WORD)?$", "password"), (r"USER(NAME)?$", "user"), (r"PORT$", "port"), (r"HOST$", "host"),
    (r"(URL|URI|SERVERS?)$", "url"), (r"(NAME|DATABASE|_DB)$", "database"),
)]
PORTS = {"5432": "postgres", "6379": "redis", "4222": "nats"}
REFUSED = re.compile(r"ECONNREFUSED|ETIMEDOUT|ENOTFOUND|connection refused|could not connect|timeout|timed out|failed", re.I)
PORT = re.compile(r"(?::|port[ =]+)(%s)\b" % "|".join(PORTS), re.I)


def expected_value(service: str, name: str) -> str:
    """The value that a name probably expects, or custom when nothing is certain."""
    if name.startswith("SPRING_DATASOURCE_URL"):
        return CUSTOM  # Java wants jdbc:postgresql://host/database, without the password.
    for pattern, value in EXPECTED:
        if pattern.search(name) and value in VALUES[service]:
            return value
    return CUSTOM


def hints(app: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    """Variables that look like the settings of a service, for the services that are not connected."""
    values = {item.get("name"): bool(item.get("value") or item.get("valueFrom")) for item in _dicts(app.get("env"))}
    for name, value in (app.get("configMapData") or {}).items():
        values.setdefault(name, bool(value))
    found: dict[str, list[dict[str, Any]]] = {}
    for service, pattern in NAMES.items():
        if service in connected_services(app):
            continue
        names = [name for name in values if isinstance(name, str) and re.fullmatch(pattern, name)]
        if names:
            found[service] = [{"variable": name, "provided": values[name]} for name in names]
    return found


def hint_warnings(app: dict[str, Any]) -> list[str]:
    return [f"{app.get('name')} seems to need {service}, which is not connected: "
            f"{', '.join(item['variable'] for item in items if not item['provided'])} is empty"
            for service, items in hints(app).items() if any(not item["provided"] for item in items)]


def log_services(lines: list[str]) -> list[str]:
    """Services that the app fails to reach, from the usual ports."""
    found = {PORTS[match.group(1)] for line in lines if REFUSED.search(line) for match in PORT.finditer(line)}
    return [service for service in VALUES if service in found]


# ── Command line ──────────────────────────────────────────────────────
KEYS_TEMPLATE = "go-template={{range $key, $_ := .data}}{{$key}} {{end}}"
SECRET_KEYS = {key for values in VALUES.values() for kind, key in values.values() if kind == SECRET}
Run = Callable[[list[str], "str | None"], "tuple[int, str, str]"]


def live_keys(namespace: str, run: Run) -> Keys:
    """Looks in the cluster. The platform may not read the passwords of the projects: creating
    a secret with the same name, as a trial, tells whether it exists. Its keys are supposed to
    be right: otherwise Kubernetes does not start the app, and says which one is missing."""
    def keys(kind: str, name: str) -> set[str] | None:
        if kind == SECRET:
            trial = {"apiVersion": "v1", "kind": SECRET, "metadata": {"name": name, "namespace": namespace}}
            code, stdout, stderr = run(["create", "--dry-run=server", "-f", "-"], json.dumps(trial))
            if "(AlreadyExists)" in stderr:
                return SECRET_KEYS
            if code == 0:
                return None
        else:
            code, stdout, stderr = run(["-n", namespace, "get", "configmap", name, "-o", KEYS_TEMPLATE], None)
            if code == 0:
                return set(stdout.split())
        if "(NotFound)" in stderr:
            return None
        raise RuntimeError(f"the services could not be checked: {(stderr or stdout).strip()}")
    return keys


def rendered_keys(manifests: str) -> dict[tuple[str, str], set[str]]:
    """Keys that the deployment itself is about to create."""
    return {(doc["kind"], doc["metadata"]["name"]): set(doc.get("data") or {}) | set(doc.get("stringData") or {})
            for doc in yaml.safe_load_all(manifests)
            if isinstance(doc, dict) and doc.get("kind") in (CONFIG, SECRET)}


def with_rendered(coming: dict[tuple[str, str], set[str]], keys: Keys) -> Keys:
    return lambda kind, name: coming.get((kind, name)) or keys(kind, name)


def project_apps(project: dict[str, Any], root: Path) -> list[dict[str, Any]]:
    """Apps of a project, completed like render-project-bundle.py does."""
    name = str(project.get("name"))
    namespace = (project.get("namespace") or {}).get("name") or f"project-{name}"
    apps = []
    for entry in _dicts(project.get("apps")):
        if "ref" in entry:
            path = root / str(entry["ref"])
            app = yaml.safe_load(path.read_text(encoding="utf-8")) if path.is_file() else None
            if isinstance(app, dict):
                apps.append(app)
        elif entry.get("name"):
            apps.append({"partOf": name, **entry, "namespace": namespace})
    return apps


def _services_of(app: dict[str, Any], folder: Path) -> dict[str, Any] | None:
    for path in sorted(folder.glob("*.project.yaml")):
        project = yaml.safe_load(path.read_text(encoding="utf-8"))
        if isinstance(project, dict) and project.get("name") == owner(app):
            return project.get("services") or {}
    return None


def main(argv: list[str], root: Path | None = None, keys: Keys | None = None) -> int:
    if len(argv) not in (1, 2):
        print("usage: service_requirements.py <app.yaml|project.yaml> [rendered-dir]", file=sys.stderr)
        return 2
    root = root or Path(__file__).resolve().parents[3]
    path = Path(argv[0])
    doc = yaml.safe_load(path.read_text(encoding="utf-8"))
    if path.name.endswith(".project.yaml") or "apps" in doc:
        apps, services = project_apps(doc, root), doc.get("services") or {}
    else:
        apps, services = [doc], _services_of(doc, path.parent)

    coming: dict[tuple[str, str], set[str]] = {}
    if len(argv) == 2:
        built = subprocess.run(["kubectl", "kustomize", argv[1]], capture_output=True, text=True)
        coming = rendered_keys(built.stdout) if built.returncode == 0 else {}

    def run(args: list[str], stdin: str | None) -> tuple[int, str, str]:
        result = subprocess.run(["kubectl", *args], input=stdin, capture_output=True, text=True)
        return result.returncode, result.stdout, result.stderr

    failed = False
    for app in apps:
        look = keys or with_rendered(coming, live_keys(str(app.get("namespace")), run))
        try:
            missing = problems(app, services, look)
        except RuntimeError as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1
        for problem in missing:
            failed = True
            print(f"ERROR: {problem_text(str(app.get('name')), problem)}", file=sys.stderr)
        for warning in hint_warnings(app):
            print(f"WARNING: {warning}", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
