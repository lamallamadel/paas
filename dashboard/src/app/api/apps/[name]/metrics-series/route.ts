import { NextRequest, NextResponse } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getAppInfo } from "@/lib/paas-cli";
import { getAppMetricsSeriesViaControlPlane } from "@/lib/control-plane-client";
import { invalidAppNameResponse } from "@/lib/validate-name";
import { RANGE_SECONDS } from "@/lib/time-ranges";

export const dynamic = "force-dynamic";

const PROMETHEUS_URL =
  process.env.PROMETHEUS_URL ||
  "http://prometheus.platform-observability.svc:9090";

type PrometheusResult = {
  status: string;
  data?: {
    resultType: string;
    result: Array<{
      metric: Record<string, string>;
      values: [number, string][];
    }>;
  };
};

const QUERIES: Record<string, (ns: string, app: string) => string> = {
  cpu: (ns, app) =>
    `sum(rate(container_cpu_usage_seconds_total{namespace="${ns}",pod=~"${app}.*",container!=""}[5m]))`,
  memory: (ns, app) =>
    `sum(container_memory_working_set_bytes{namespace="${ns}",pod=~"${app}.*",container!=""})`,
  network_rx: (ns, app) =>
    `sum(rate(container_network_receive_bytes_total{namespace="${ns}",pod=~"${app}.*"}[5m]))`,
  network_tx: (ns, app) =>
    `sum(rate(container_network_transmit_bytes_total{namespace="${ns}",pod=~"${app}.*"}[5m]))`,
  restarts: (ns, app) =>
    `sum(kube_pod_container_status_restarts_total{namespace="${ns}",pod=~"${app}.*"})`,
};

const STEP_MAP: Record<string, string> = {
  "1h": "30s",
  "6h": "120s",
  "24h": "300s",
  "7d": "1800s",
};

async function queryPrometheus(
  query: string,
  range: string
): Promise<[number, string][]> {
  const now = Math.floor(Date.now() / 1000);
  const seconds = RANGE_SECONDS[range] || 3600;
  const step = STEP_MAP[range] || "60s";
  const start = now - seconds;

  const url = new URL(`${PROMETHEUS_URL}/api/v1/query_range`);
  url.searchParams.set("query", query);
  url.searchParams.set("start", String(start));
  url.searchParams.set("end", String(now));
  url.searchParams.set("step", step);

  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    return [];
  }

  const data: PrometheusResult = await res.json();
  if (data.status !== "success" || !data.data?.result?.length) {
    return [];
  }

  return data.data.result[0].values;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("get", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("get", identity.roles), { status: 403 });
  }

  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const range = request.nextUrl.searchParams.get("range") || "1h";
  const metricsParam = request.nextUrl.searchParams.get("metrics") || "cpu,memory";
  const requestedMetrics = metricsParam.split(",").filter((m) => m in QUERIES);

  if (requestedMetrics.length === 0) {
    return NextResponse.json(
      { error: "No valid metrics requested" },
      { status: 400 }
    );
  }

  const controlPlaneResult = await getAppMetricsSeriesViaControlPlane(name, {
    range,
    metrics: requestedMetrics,
  }).catch(() => null);
  if (controlPlaneResult) {
    return NextResponse.json(controlPlaneResult);
  }

  let namespace: string;
  try {
    const info = getAppInfo(name);
    namespace = info.namespace;
  } catch {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }

  try {
    const series = await Promise.all(
      requestedMetrics.map(async (metric) => {
        const query = QUERIES[metric](namespace, name);
        const values = await queryPrometheus(query, range);
        return { metric, values };
      })
    );

    return NextResponse.json({ name, namespace, range, series });
  } catch (err) {
    return NextResponse.json(
      {
        error: "Prometheus query failed",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 502 }
    );
  }
}
