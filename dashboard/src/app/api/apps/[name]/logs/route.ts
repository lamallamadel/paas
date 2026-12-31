import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getAppLogsStreamViaControlPlane, getAppLogsViaControlPlane } from "@/lib/control-plane-client";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("logs", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("logs", identity.roles), { status: 403 });
  }

  const url = new URL(request.url);
  const follow = url.searchParams.get("follow") === "true";
  const previous = url.searchParams.get("previous") === "true";

  if (!follow) {
    const controlPlaneResult = await getAppLogsViaControlPlane(name, { previous }).catch(controlPlaneRefusal);
    if (controlPlaneResult instanceof Response) return controlPlaneResult;
    if (!controlPlaneResult) {
      return NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
    }

    return NextResponse.json({
      ...controlPlaneResult,
      output:
        typeof controlPlaneResult.output === "string"
          ? controlPlaneResult.output
          : (controlPlaneResult.lines || []).join("\n"),
      previous,
    });
  }

  const controlPlaneStream = await getAppLogsStreamViaControlPlane(name, { previous }).catch(controlPlaneRefusal);
  if (controlPlaneStream instanceof Response) return controlPlaneStream;
  if (!controlPlaneStream) {
    return NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
  }

  return new Response(controlPlaneStream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
