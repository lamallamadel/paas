import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { listAuditViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("audit:read", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("audit:read", identity.roles), { status: 403 });
  }

  const audit = await listAuditViaControlPlane(200).catch(() => null);
  if (!audit) {
    return NextResponse.json({ error: "Le journal n’a pas pu être lu." }, { status: 502 });
  }
  return NextResponse.json(audit);
}
