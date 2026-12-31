import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getPlatformModuleViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("platform:read", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("platform:read", identity.roles), { status: 403 });
  }

  const controlPlaneResult = await getPlatformModuleViaControlPlane("observability").catch(() => null);
  if (!controlPlaneResult) {
    return NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
  }

  return NextResponse.json(controlPlaneResult);
}
