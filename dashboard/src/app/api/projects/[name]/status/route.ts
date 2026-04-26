import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getProjectStatus } from "@/lib/paas-cli";
import { getProjectStatusViaControlPlane } from "@/lib/control-plane-client";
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
  if (!canPerformAction("get", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("get", identity.roles), { status: 403 });
  }

  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  try {
    const controlPlaneResult = await getProjectStatusViaControlPlane(name).catch(() => null);
    if (controlPlaneResult) {
      return NextResponse.json(controlPlaneResult);
    }
    return NextResponse.json(getProjectStatus(name));
  } catch {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
}
