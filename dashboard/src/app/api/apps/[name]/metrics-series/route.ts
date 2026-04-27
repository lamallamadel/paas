import { NextRequest, NextResponse } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getAppMetricsSeriesViaControlPlane } from "@/lib/control-plane-client";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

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
  });
  if (!controlPlaneResult) {
    return NextResponse.json(
      { error: "Control-plane unavailable for app metrics series", source: "control-plane" },
      { status: 503 }
    );
  }

  return NextResponse.json(controlPlaneResult);
}
