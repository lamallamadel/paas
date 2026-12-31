import { NextResponse, type NextRequest } from "next/server";
import {
  auditAction,
  canPerformAction,
  checkRateLimit,
  forbiddenActionResponse,
  getRequesterId,
} from "@/lib/action-guard";
import { operationHttpStatus, rollbackAppViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import { DASHBOARD_APP_NAME, selfDeployErrorResponse } from "@/lib/self-deploy-guard";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  if (name === DASHBOARD_APP_NAME) {
    return NextResponse.json(selfDeployErrorResponse("deploy"), { status: 409 });
  }

  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const requesterId = getRequesterId(request.headers);
  const audit = (outcome: "success" | "error" | "rate_limited" | "forbidden", detail?: string) =>
    auditAction({ action: "rollback", appName: name, requesterId, outcome, detail });

  if (!canPerformAction("rollback", identity.roles)) {
    audit("forbidden");
    return NextResponse.json(forbiddenActionResponse("rollback", identity.roles), { status: 403 });
  }

  const revision = (await request.json().catch(() => null))?.revision;
  if (!Number.isInteger(revision) || revision < 1) {
    return NextResponse.json({ error: "revision must be a positive integer" }, { status: 400 });
  }

  if (!checkRateLimit("rollback", requesterId)) {
    audit("rate_limited");
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const result = await rollbackAppViaControlPlane(name, revision);
    if (!result) {
      audit("error", "Control-plane unavailable");
      return NextResponse.json({ error: "Control-plane unavailable for rollback" }, { status: 503 });
    }
    audit(result.success ? "success" : "error", `revision ${revision}`);
    return NextResponse.json(result, { status: result.success ? operationHttpStatus(result) : 500 });
  } catch (error) {
    const refused = controlPlaneRefusal(error);
    if (refused) return refused;
    const message = error instanceof Error ? error.message : "Rollback failed";
    audit("error", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
