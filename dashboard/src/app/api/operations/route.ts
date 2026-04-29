import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { listOperationsViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("operations:read", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("operations:read", identity.roles), { status: 403 });
  }

  const url = new URL(request.url);
  const rawLimit = url.searchParams.get("limit") || "50";
  const status = url.searchParams.get("status") || undefined;
  const limit = Number.parseInt(rawLimit, 10);

  if (!Number.isInteger(limit)) {
    return NextResponse.json({ error: "limit must be an integer" }, { status: 400 });
  }

  const operations = await listOperationsViaControlPlane({ limit, status }).catch(() => null);
  if (!operations) {
    return NextResponse.json({ error: "operations not found or control-plane unavailable" }, { status: 502 });
  }

  return NextResponse.json(operations);
}
