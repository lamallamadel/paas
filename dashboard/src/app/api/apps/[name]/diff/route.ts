import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getAppDiffViaControlPlane } from "@/lib/control-plane-client";
import { invalidAppNameResponse } from "@/lib/validate-name";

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
  if (!canPerformAction("diff", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("diff", identity.roles), { status: 403 });
  }

  try {
    const controlPlaneResult = await getAppDiffViaControlPlane(name);
    if (!controlPlaneResult) {
      return NextResponse.json(
        { error: "Control-plane unavailable for app diff", source: "control-plane" },
        { status: 503 }
      );
    }
    return NextResponse.json(controlPlaneResult);
  } catch {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }
}
