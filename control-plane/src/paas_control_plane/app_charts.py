"""Metrics published by the apps: handed to Prometheus at each deployment, and read back as charts."""
from __future__ import annotations

import importlib.util
import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path
from types import ModuleType
from typing import Any

import yaml

from .app_metrics_series import RANGE_SECONDS, STEP_MAP, _prometheus_url
from .app_readonly import find_app_contract
from .k8s_runtime import run_kubectl

CONFIG = ["-n", "platform-observability"]
# Beyond, the curves cannot be told apart.
MAX_CURVES = 5


def _load() -> ModuleType:
    path = Path(__file__).resolve().parents[3] / "infra/scripts/platform/app_metrics.py"
    spec = importlib.util.spec_from_file_location("app_metrics", path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


rules = _load()


def _published(root: Path) -> dict[str, str] | None:
    """None when this cluster has no Prometheus."""
    code, stdout, stderr = run_kubectl(root, [*CONFIG, "get", "configmap", "prometheus-apps", "-o", "json"])
    if code != 0:
        if "NotFound" in stderr:
            return None
        raise RuntimeError(f"the metrics of the apps cannot be read: {stderr.strip()}")
    return json.loads(stdout).get("data") or {}


def _write(root: Path, changes: dict[str, str | None]) -> None:
    if not changes:
        return
    # Only these keys: another deployment may write its own at the same time.
    code, _, stderr = run_kubectl(root, [*CONFIG, "patch", "configmap", "prometheus-apps", "--type", "merge",
                                         "-p", json.dumps({"data": changes})])
    if code != 0:
        raise RuntimeError(f"the metrics of the apps cannot be changed: {stderr.strip()}")


def publish(root: Path, apps: list[dict[str, Any]]) -> None:
    """Prometheus reads what these apps now declare, and forgets what they no longer declare."""
    current = _published(root)
    if current is None:
        if any(app.get("metrics") for app in apps):
            raise RuntimeError("the metrics of the app are not collected: this cluster has no Prometheus")
        return
    changes: dict[str, str | None] = {}
    for app in apps:
        namespace, name = str(app["namespace"]), str(app["name"])
        wanted = rules.files(app)
        names = rules.file_names(namespace, name)
        changes.update({key: wanted.get(key) for key in names if wanted.get(key) != current.get(key)})
        if not wanted and any(key in current for key in names):
            # Applying a contract never deletes: the access of Prometheus is taken back here.
            access = rules.service_name(app)
            run_kubectl(root, ["-n", namespace, "delete", f"networkpolicy/{access}", f"service/{access}",
                               "--ignore-not-found"])
    _write(root, changes)


def withdraw(root: Path, namespace: str, name: str) -> None:
    current = _published(root) or {}
    _write(root, {key: None for key in rules.file_names(namespace, name) if key in current})


def withdraw_project(root: Path, namespace: str) -> None:
    _write(root, {key: None for key in _published(root) or {} if key.startswith(f"{namespace}.")})


def ask_prometheus(path: str, params: dict[str, str]) -> dict[str, Any]:
    with urllib.request.urlopen(f"{_prometheus_url()}/api/v1/{path}?{urllib.parse.urlencode(params)}", timeout=10) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if payload.get("status") != "success":
        raise ValueError("Prometheus refused the question")
    return payload["data"]


def _highest(values: list[list[Any]]) -> float:
    return max((number for _, text in values if math.isfinite(number := float(text))), default=-math.inf)


def _curves(app: dict[str, Any], chart: dict[str, Any], range_name: str, now: int) -> tuple[list[dict[str, Any]], int]:
    seconds, step = RANGE_SECONDS[range_name], STEP_MAP[range_name]
    # A window shorter than the step would skip what happened between two points.
    window = f"{max(300, int(step.rstrip('s')))}s"
    found = ask_prometheus("query_range", {"query": rules.query(app, chart, window), "start": str(now - seconds),
                                           "end": str(now), "step": step})["result"]
    curves = [{"label": str(item["metric"].get(chart.get("by"), "")), "values": item["values"]} for item in found]
    shown = sorted(curves, key=lambda curve: _highest(curve["values"]), reverse=True)[:MAX_CURVES]
    return sorted(shown, key=lambda curve: curve["label"]), len(curves) - len(shown)


def _is_public(app: dict[str, Any]) -> bool:
    ports = [app.get("port"), *(item.get("targetPort") for item in (app.get("service") or {}).get("ports") or [])]
    return bool(app.get("ingress")) and rules.port(app) in ports


def app_charts_json(root: Path, app_name: str, *, range_name: str = "1h") -> dict[str, Any]:
    app = yaml.safe_load(find_app_contract(root, app_name).read_text(encoding="utf-8"))
    range_name = range_name if range_name in RANGE_SECONDS else "1h"
    payload: dict[str, Any] = {"name": app["name"], "range": range_name, "state": "none", "error": None,
                               "public": False, "charts": []}
    if not app.get("metrics") or rules.contract_errors(app):
        return payload
    payload["public"] = _is_public(app)
    now = int(time.time())
    try:
        targets = ask_prometheus("targets", {"state": "active", "scrapePool": rules.job(app)})["activeTargets"]
        down = next((target for target in targets if target["health"] == "down"), None)
        payload["state"] = "unreadable" if down else "ok" if targets else "waiting"
        payload["error"] = down["lastError"] if down else None
        for chart in app["metrics"]["charts"]:
            series, hidden = _curves(app, chart, range_name, now)
            payload["charts"].append({
                "title": chart["title"], "show": chart.get("show", "value"), "unit": chart.get("unit"),
                "by": chart.get("by"), "above": (chart.get("alert") or {}).get("above"),
                "series": series, "hidden": hidden,
            })
    except (OSError, ValueError, KeyError) as exc:
        payload.update(state="unavailable", error=str(exc), charts=[])
    return payload
