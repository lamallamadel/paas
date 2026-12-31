import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import {
  refreshAppViaControlPlane,
  operationHttpStatus,
} from "@/lib/control-plane-client";
import { invalidAppNameResponse } from "@/lib/validate-name";
import {
  auditAction,
  canPerformAction,
  checkRateLimit,
  forbiddenActionResponse,
  getRequesterId,
} from "@/lib/action-guard";
import { DASHBOARD_APP_NAME, selfDeployErrorResponse } from "@/lib/self-deploy-guard";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  if (name === DASHBOARD_APP_NAME) {
    return NextResponse.json(selfDeployErrorResponse("refresh"), { status: 409 });
  }

  const requesterId = getRequesterId(request.headers);
  const identity = await requireIdentity(request);

  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("deploy", identity.roles)) {
    auditAction({
      action: "refresh",
      appName: name,
      requesterId,
      outcome: "forbidden",
      detail: JSON.stringify(forbiddenActionResponse("deploy", identity.roles)),
    });
    return NextResponse.json(forbiddenActionResponse("deploy", identity.roles), {
      status: 403,
    });
  }

  if (!checkRateLimit("refresh", requesterId)) {
    auditAction({
      action: "refresh",
      appName: name,
      requesterId,
      outcome: "rate_limited",
    });
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const result = await refreshAppViaControlPlane(name);
    if (!result) {
      const message = "Control-plane unavailable for refresh";
      auditAction({
        action: "refresh",
        appName: name,
        requesterId,
        outcome: "error",
        detail: message,
      });
      return NextResponse.json({ error: message, source: "control-plane" }, { status: 503 });
    }
    auditAction({
      action: "refresh",
      appName: name,
      requesterId,
      outcome: result.success ? "success" : "error",
      detail: result.output.split("\n").slice(-3).join(" | "),
    });
    if (!result.success) {
      return NextResponse.json(result, { status: 500 });
    }
    return NextResponse.json(result, { status: operationHttpStatus(result) });
  } catch (error) {
    const refused = controlPlaneRefusal(error);
    if (refused) return refused;
    const message = error instanceof Error ? error.message : "Refresh failed";
    auditAction({
      action: "refresh",
      appName: name,
      requesterId,
      outcome: "error",
      detail: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
