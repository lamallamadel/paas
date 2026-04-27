import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getProjectEventsViaControlPlane } from "@/lib/control-plane-client";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("events", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("events", identity.roles), { status: 403 });
  }

  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  try {
    const controlPlaneResult = await getProjectEventsViaControlPlane(name);
    if (!controlPlaneResult) {
      return NextResponse.json(
        { error: "Control-plane unavailable for project events", source: "control-plane" },
        { status: 503 }
      );
    }
    return NextResponse.json(controlPlaneResult);
  } catch {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
}
