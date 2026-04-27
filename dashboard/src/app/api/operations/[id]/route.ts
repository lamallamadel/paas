import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { getOperationViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("get", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("get", identity.roles), { status: 403 });
  }

  const { id } = await params;
  if (!/^op_[a-f0-9]+$/.test(id)) {
    return NextResponse.json({ error: "invalid operation id" }, { status: 400 });
  }

  const operation = await getOperationViaControlPlane(id).catch(() => null);
  if (!operation) {
    return NextResponse.json({ error: "operation not found or control-plane unavailable" }, { status: 404 });
  }

  return NextResponse.json(operation);
}
