"""Metrics that an app publishes itself, and the charts and alerts made from them.

    metrics:
      port: 9100
      charts:
        - {title: Requêtes, metric: http_requests_total, show: rate, by: status}
        - {title: Missions, metric: jobs, show: value, alert: {above: 50, for: 10m}}

Prometheus only keeps the declared metrics. They are stored as app:<name>, with the namespace and
the name of the app set by the platform: an app can imitate neither another app nor the platform.
Everything written here ends up in the configuration of Prometheus, shared by all the apps, so
files() refuses a contract that contract_errors() would refuse.
"""
from __future__ import annotations

import math
import re
from typing import Any

import yaml

MONITORING = "platform-observability"
SHOW = ("value", "rate", "p95")
MAX_CHARTS = 12
# Measures kept for each instance of an app. Beyond, Prometheus refuses them all.
MAX_SAMPLES = 1000

METRIC = re.compile(r"[a-zA-Z_][a-zA-Z0-9_]{0,120}")
LABEL = re.compile(r"[a-zA-Z_][a-zA-Z0-9_]{0,60}")
TITLE = re.compile(r"[^{}\x00-\x1f\x7f]{1,60}")
UNIT = re.compile(r"[^{}\s\x00-\x1f\x7f]{1,12}")
PATH = re.compile(r"/[A-Za-z0-9._~/-]{0,200}")
DURATION = re.compile(r"[1-9][0-9]?[mh]")


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _matches(pattern: re.Pattern[str], value: Any) -> bool:
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _chart_errors(chart: Any, path: str) -> list[str]:
    if not isinstance(chart, dict):
        return [f"{path}: an object is required"]
    errors = []
    for key, pattern, wanted in (("title", TITLE, "1 to 60 characters, without braces"),
                                 ("metric", METRIC, "the name of a metric"),
                                 ("by", LABEL, "the name of a label"),
                                 ("unit", UNIT, "1 to 12 characters, without spaces")):
        if (key in chart or key in ("title", "metric")) and not _matches(pattern, chart.get(key)):
            errors.append(f"{path}.{key}: {wanted} is required")
    if chart.get("show", "value") not in SHOW:
        errors.append(f"{path}.show: use one of: {', '.join(SHOW)}")
    alert = chart.get("alert")
    if alert is not None:
        if not isinstance(alert, dict) or not _number(alert.get("above")):
            errors.append(f"{path}.alert.above: a number is required")
        elif not _matches(DURATION, alert.get("for", "10m")):
            errors.append(f"{path}.alert.for: a duration such as 10m or 2h is required")
    return errors


def contract_errors(app: Any, prefix: str = "") -> list[str]:
    metrics = app.get("metrics") if isinstance(app, dict) else None
    if metrics is None:
        return []
    path = f"- {prefix}metrics"
    if not isinstance(metrics, dict):
        return [f"{path}: an object is required"]
    errors = [] if app.get("scope", "project") == "project" else [f"{path}: only for the apps of a project"]
    number = port(app)
    if isinstance(number, bool) or not isinstance(number, int) or not 1 <= number <= 65535:
        errors.append(f"{path}.port: a port number is required")
    if not _matches(PATH, metrics.get("path", "/metrics")):
        errors.append(f"{path}.path: a path such as /metrics is required")
    charts = metrics.get("charts")
    if not isinstance(charts, list) or not 1 <= len(charts) <= MAX_CHARTS:
        return [*errors, f"{path}.charts: 1 to {MAX_CHARTS} charts are required"]
    titles = [chart.get("title") for chart in charts if isinstance(chart, dict)]
    for i, chart in enumerate(charts):
        errors += _chart_errors(chart, f"{path}.charts.{i}")
        if isinstance(chart, dict) and titles.index(chart.get("title")) < i:
            errors.append(f"{path}.charts.{i}.title: already used by another chart")
    return errors


def port(app: dict[str, Any]) -> Any:
    """Inside the container, like the port of the app."""
    return app["metrics"].get("port", app.get("port"))


def job(app: dict[str, Any]) -> str:
    return f"app/{app['namespace']}/{app['name']}"


def service_name(app: dict[str, Any]) -> str:
    return f"{app['name']}-paas-metrics"


def file_names(namespace: str, name: str) -> list[str]:
    return [f"{namespace}.{name}.scrape.yml", f"{namespace}.{name}.rules.yml"]


def _stored(chart: dict[str, Any]) -> str:
    return chart["metric"] + ("_bucket" if chart.get("show") == "p95" else "")


def query(app: dict[str, Any], chart: dict[str, Any], window: str = "5m") -> str:
    """Adds up the instances of the app, with one curve for each value of the label."""
    selector = f'app:{_stored(chart)}{{namespace="{app["namespace"]}",app="{app["name"]}"}}'
    by = chart.get("by")
    if chart.get("show") == "p95":
        labels = f"le, {by}" if by else "le"
        return f"histogram_quantile(0.95, sum by ({labels}) (rate({selector}[{window}])))"
    group = f" by ({by}) " if by else ""
    return f"sum{group}({f'rate({selector}[{window}])' if chart.get('show') == 'rate' else selector})"


def _scrape(app: dict[str, Any]) -> dict[str, Any]:
    kept = "|".join(sorted({_stored(chart) for chart in app["metrics"]["charts"]}))
    return {"scrape_configs": [{
        "job_name": job(app),
        "metrics_path": app["metrics"].get("path", "/metrics"),
        "fallback_scrape_protocol": "PrometheusText0.0.4",
        # The app chooses neither its name, nor the date, nor where Prometheus goes next.
        "honor_labels": False,
        "honor_timestamps": False,
        "follow_redirects": False,
        "body_size_limit": "5MB",
        "sample_limit": MAX_SAMPLES,
        "label_limit": 20,
        "label_value_length_limit": 200,
        # One address for each instance.
        "dns_sd_configs": [{"names": [f"{service_name(app)}.{app['namespace']}.svc.cluster.local"],
                            "type": "A", "port": port(app)}],
        "relabel_configs": [{"target_label": "namespace", "replacement": app["namespace"]},
                            {"target_label": "app", "replacement": app["name"]}],
        "metric_relabel_configs": [
            {"action": "keep", "source_labels": ["__name__"], "regex": kept},
            {"source_labels": ["__name__"], "target_label": "__name__", "replacement": "app:$1"},
        ],
    }]}


def _rules(app: dict[str, Any]) -> dict[str, Any] | None:
    rules = []
    for chart in app["metrics"]["charts"]:
        alert = chart.get("alert")
        if not alert:
            continue
        by, unit = chart.get("by"), chart.get("unit")
        curve = f" ({{{{ $labels.{by} }}}})" if by else ""
        unit = f" {unit}" if unit else ""
        rules.append({
            "alert": "SeuilDepasse",
            "expr": f"{query(app, chart)} > {alert['above']}",
            "for": alert.get("for", "10m"),
            "labels": {"namespace": app["namespace"], "app": app["name"], "chart": chart["title"]},
            "annotations": {"summary": f"{chart['title']}{curve}, {app['name']} ({app['namespace']}) : "
                                       f"{{{{ printf \"%.4g\" $value }}}}{unit}, "
                                       f"au-dessus du seuil de {alert['above']}{unit}."},
        })
    return {"groups": [{"name": job(app), "rules": rules}]} if rules else None


def files(app: dict[str, Any]) -> dict[str, str]:
    """Files read by Prometheus for this app. None without metrics."""
    if not app.get("metrics"):
        return {}
    errors = contract_errors(app)
    if errors:
        raise ValueError("\n".join(errors))
    names = file_names(app["namespace"], app["name"])
    documents = zip(names, (_scrape(app), _rules(app)))
    return {name: yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, width=1000) for name, doc in documents if doc}


def resources(app: dict[str, Any]) -> list[dict[str, Any]]:
    """What lets Prometheus find the instances of the app, and reach this port only."""
    itself = {"app.kubernetes.io/name": app["name"]}
    metadata = {"name": service_name(app), "namespace": app["namespace"]}
    ports = [{"protocol": "TCP", "port": port(app)}]
    return [
        {"apiVersion": "v1", "kind": "Service", "metadata": metadata,
         "spec": {"clusterIP": "None", "selector": itself, "ports": [{"name": "metrics", **ports[0]}]}},
        {"apiVersion": "networking.k8s.io/v1", "kind": "NetworkPolicy", "metadata": metadata,
         "spec": {"podSelector": {"matchLabels": itself}, "policyTypes": ["Ingress"], "ingress": [{
             "from": [{"namespaceSelector": {"matchLabels": {"kubernetes.io/metadata.name": MONITORING}},
                       "podSelector": {"matchLabels": {"app.kubernetes.io/name": "prometheus"}}}],
             "ports": ports}]}},
    ]
