from __future__ import annotations

import json
import os
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import yaml

from .app_readonly import find_app_contract


RANGE_SECONDS: dict[str, int] = {
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "6h": 21600,
    "24h": 86400,
    "7d": 604800,
}

STEP_MAP: dict[str, str] = {
    "15m": "15s",
    "30m": "30s",
    "1h": "30s",
    "6h": "120s",
    "24h": "300s",
    "7d": "1800s",
}

ALLOWED_METRICS = {"cpu", "memory", "network_rx", "network_tx", "restarts"}


def _prometheus_url() -> str:
    return os.environ.get(
        "PROMETHEUS_URL",
        "http://prometheus.platform-observability.svc:9090",
    ).rstrip("/")


def _load_app_contract(root: Path, app_name: str) -> dict[str, Any]:
    contract_path = find_app_contract(root, app_name)
    data = yaml.safe_load(contract_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"app contract must be a YAML object: {contract_path}")
    return data


def _metric_query(metric: str, namespace: str, app_name: str) -> str:
    # Deployment pods are <app>-<replicaset>-<5 characters>: "<app>.*" would also match other apps.
    pods = f"{app_name}-[a-z0-9]+-[a-z0-9]{{5}}"
    queries = {
        "cpu": f'sum(rate(container_cpu_usage_seconds_total{{namespace="{namespace}",pod=~"{pods}",container!=""}}[5m]))',
        "memory": f'sum(container_memory_working_set_bytes{{namespace="{namespace}",pod=~"{pods}",container!=""}})',
        "network_rx": f'sum(rate(container_network_receive_bytes_total{{namespace="{namespace}",pod=~"{pods}"}}[5m]))',
        "network_tx": f'sum(rate(container_network_transmit_bytes_total{{namespace="{namespace}",pod=~"{pods}"}}[5m]))',
        "restarts": f'sum(kube_pod_container_status_restarts_total{{namespace="{namespace}",pod=~"{pods}"}})',
    }
    return queries[metric]


def _query_prometheus(query: str, range_name: str, warnings: list[str]) -> list[list[float | str]]:
    now = int(time.time())
    seconds = RANGE_SECONDS.get(range_name, 3600)
    step = STEP_MAP.get(range_name, "60s")
    start = now - seconds

    params = urllib.parse.urlencode(
        {
            "query": query,
            "start": str(start),
            "end": str(now),
            "step": step,
        }
    )
    url = f"{_prometheus_url()}/api/v1/query_range?{params}"

    try:
        with urllib.request.urlopen(url, timeout=10) as response:
            raw = response.read().decode("utf-8")
    except Exception as exc:
        warnings.append(f"prometheus query unavailable: {exc}")
        return []

    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        warnings.append(f"prometheus returned invalid JSON: {exc}")
        return []

    if payload.get("status") != "success":
        warnings.append("prometheus query did not return success")
        return []

    result = payload.get("data", {}).get("result", [])
    if not result:
        return []

    values = result[0].get("values", [])
    if not isinstance(values, list):
        return []

    return values


def app_metrics_series_json(
    root: Path,
    app_name: str,
    *,
    range_name: str = "1h",
    metrics: list[str] | None = None,
) -> dict[str, Any]:
    doc = _load_app_contract(root, app_name)
    namespace = str(doc.get("namespace") or "")

    requested = [metric for metric in (metrics or ["cpu", "memory"]) if metric in ALLOWED_METRICS]
    if not requested:
        requested = ["cpu", "memory"]

    warnings: list[str] = []
    series = []
    for metric in requested:
        query = _metric_query(metric, namespace, app_name)
        values = _query_prometheus(query, range_name, warnings)
        series.append({"metric": metric, "values": values})

    # Keep warnings concise when Prometheus is unreachable and multiple metrics were requested.
    deduped_warnings = list(dict.fromkeys(warnings))

    return {
        "name": app_name,
        "namespace": namespace,
        "range": range_name,
        "series": series,
        "warnings": deduped_warnings,
    }
