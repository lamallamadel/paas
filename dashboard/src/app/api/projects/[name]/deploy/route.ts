import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import {
  deployProjectViaControlPlane,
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

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const requesterId = getRequesterId(request.headers);
  const identity = await requireIdentity(request);

  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("project:deploy", identity.roles)) {
    auditAction({
      action: "project:deploy",
      appName: name,
      requesterId,
      outcome: "forbidden",
      detail: JSON.stringify(forbiddenActionResponse("project:deploy", identity.roles)),
    });
    return NextResponse.json(forbiddenActionResponse("project:deploy", identity.roles), {
      status: 403,
    });
  }

  if (!checkRateLimit("project:deploy", requesterId)) {
    auditAction({
      action: "project:deploy",
      appName: name,
      requesterId,
      outcome: "rate_limited",
    });
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const result = await deployProjectViaControlPlane(name);
    if (!result) {
      const message = "Control-plane unavailable for project deploy";
      auditAction({
        action: "project:deploy",
        appName: name,
        requesterId,
        outcome: "error",
        detail: message,
      });
      return NextResponse.json({ error: message, source: "control-plane" }, { status: 503 });
    }
    auditAction({
      action: "project:deploy",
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
    const message = error instanceof Error ? error.message : "Deploy failed";
    auditAction({
      action: "project:deploy",
      appName: name,
      requesterId,
      outcome: "error",
      detail: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
