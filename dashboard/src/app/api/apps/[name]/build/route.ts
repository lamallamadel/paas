import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { invalidAppNameResponse } from "@/lib/validate-name";
import { getAppBuildStatusViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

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
  if (!canPerformAction("doctor", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("doctor", identity.roles), { status: 403 });
  }

  const controlPlaneResult = await getAppBuildStatusViaControlPlane(name).catch(() => null);
  if (!controlPlaneResult) {
    return NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
  }

  return NextResponse.json(controlPlaneResult);
}
