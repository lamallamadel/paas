import { NextResponse, type NextRequest } from "next/server";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { listRevisionsViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("revisions", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("revisions", identity.roles), { status: 403 });
  }

  const result = await listRevisionsViaControlPlane(name).catch(() => null);
  if (!result) {
    return NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
  }
  return NextResponse.json(result);
}
