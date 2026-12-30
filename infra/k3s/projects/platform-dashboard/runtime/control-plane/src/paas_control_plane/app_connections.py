"""Services of an app: the ones it uses, and the ones it seems to need."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from .app_logs import app_logs_json
from .app_readonly import find_app_contract
from .k8s_runtime import run_kubectl
from .service_needs import cluster_keys, project_of, rules


def _log_services(root: Path, app_name: str) -> list[str]:
    try:
        return rules.log_services([str(line) for line in app_logs_json(root, app_name).get("lines") or []])
    except Exception:
        return []


def _described(app: dict[str, Any], service: str, name: str, value: str) -> dict[str, Any]:
    kind, key = rules.VALUES[service].get(value, (rules.TEXT, ""))
    if kind == rules.TEXT:
        return {"name": name, "value": value}
    return {"name": name, "value": value, "source": f"{kind} {rules.object_name(app, service, kind)}", "key": key}


def app_connections_json(root: Path, app_name: str) -> dict[str, Any]:
    app = yaml.safe_load(find_app_contract(root, app_name).read_text(encoding="utf-8"))
    project = project_of(root, app)
    services = (project or {}).get("services") or {}

    # This account cannot look for secrets, even as a trial: they are checked by the deployment.
    look = cluster_keys(root, str(app.get("namespace")), run_kubectl)

    def keys(kind: str, name: str) -> set[str] | None:
        return rules.SECRET_KEYS if kind == rules.SECRET else look(kind, name)

    verified = True
    try:
        problems = rules.problems(app, services if project else None, keys)
    except Exception:
        verified = False
        problems = rules.problems(app, services if project else None, None)

    connected = dict(rules.needs(app))
    hints = rules.hints(app)
    in_logs = _log_services(root, app_name)
    items = []
    for service in rules.VALUES:
        found = hints.get(service, [])
        names = [item["variable"] for item in found]
        proposal = ({name: rules.expected_value(service, name) for name in names} if names
                    else {name: value for value, name in ((v, k) for k, v in rules.usual_names(service).items())})
        items.append({
            "service": service,
            "available": ((services.get(service) or {}).get("mode") or "none") != "none",
            "connected": service in connected,
            "values": list(rules.VALUES[service]),
            "variables": [_described(app, service, name, value) for name, value in connected.get(service, {}).items()],
            "problems": [problem for problem in problems if problem["service"] == service],
            "hints": found,
            "inLogs": service in in_logs,
            "suggested": service not in connected
            and (service in in_logs or any(not item["provided"] for item in found)),
            "proposal": [{"name": name, "value": value} for name, value in proposal.items()],
        })
    return {"name": app["name"], "project": (project or {}).get("name"), "verified": verified, "services": items}
