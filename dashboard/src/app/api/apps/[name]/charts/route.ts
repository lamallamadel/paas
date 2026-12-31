import { NextResponse, type NextRequest } from "next/server";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getAppChartsViaControlPlane } from "@/lib/control-plane-client";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import { requireIdentity } from "@/lib/require-identity";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canPerformAction("get", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("get", identity.roles), { status: 403 });
  }
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  try {
    const charts = await getAppChartsViaControlPlane(name, request.nextUrl.searchParams.get("range") || "1h");
    if (charts) return NextResponse.json(charts);
  } catch (error) {
    const refusal = controlPlaneRefusal(error);
    if (refusal) return refusal;
  }
  return NextResponse.json({ error: "Control-plane unavailable for app charts" }, { status: 503 });
}
