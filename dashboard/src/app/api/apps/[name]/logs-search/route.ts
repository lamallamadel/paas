import { NextRequest, NextResponse } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getAccessViaControlPlane, getAppInfoViaControlPlane } from "@/lib/control-plane-client";
import { invalidAppNameResponse } from "@/lib/validate-name";
import { logQuery } from "@/lib/diagnostics";
import { RANGE_SECONDS } from "@/lib/time-ranges";

export const dynamic = "force-dynamic";

const LOKI_URL =
  process.env.LOKI_URL ||
  "http://loki.platform-observability.svc:3100";

type LokiStream = {
  stream: Record<string, string>;
  values: [string, string][];
};

type LokiResponse = {
  status: string;
  data?: {
    resultType: string;
    result: LokiStream[];
  };
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("logs", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("logs", identity.roles), { status: 403 });
  }

  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const range = request.nextUrl.searchParams.get("range") || "1h";
  const filter = request.nextUrl.searchParams.get("filter") || "";
  const level = request.nextUrl.searchParams.get("level") || "";
  const limit = Math.min(
    Number(request.nextUrl.searchParams.get("limit")) || 500,
    2000
  );

  // Loki answers to the dashboard for every app: the rights are checked here.
  const access = await getAccessViaControlPlane({ app: name }).catch(() => null);
  if (!access) return NextResponse.json({ error: "control-plane unavailable" }, { status: 503 });
  if (!access.permissions.includes("apps:diagnose")) {
    return NextResponse.json(forbiddenActionResponse("logs", identity.roles), { status: 403 });
  }

  let namespace: string;
  try {
    const info = await getAppInfoViaControlPlane(name);
    if (!info) {
      return NextResponse.json(
        { error: "Control-plane unavailable for app info", source: "control-plane" },
        { status: 503 }
      );
    }
    namespace = info.namespace;
  } catch {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }

  try {
    const logql = logQuery(namespace, name, { filter, level });

    const now = Date.now();
    const seconds = RANGE_SECONDS[range] || 3600;
    const start = (now - seconds * 1000) * 1_000_000; // nanoseconds
    const end = now * 1_000_000;

    const url = new URL(`${LOKI_URL}/loki/api/v1/query_range`);
    url.searchParams.set("query", logql);
    url.searchParams.set("start", String(start));
    url.searchParams.set("end", String(end));
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("direction", "backward");

    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return NextResponse.json(
        { error: "Loki query failed", detail: text },
        { status: 502 }
      );
    }

    const data: LokiResponse = await res.json();

    // Flatten streams into sorted entries
    const entries: { ts: string; line: string; labels: Record<string, string> }[] = [];

    for (const stream of data.data?.result ?? []) {
      for (const [tsNano, line] of stream.values) {
        entries.push({
          ts: new Date(Number(tsNano) / 1_000_000).toISOString(),
          line,
          labels: stream.stream,
        });
      }
    }

    // Sort newest first
    entries.sort((a, b) => b.ts.localeCompare(a.ts));

    return NextResponse.json({
      name,
      namespace,
      range,
      filter,
      level,
      total: entries.length,
      entries: entries.slice(0, limit),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "Log search failed",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 502 }
    );
  }
}
