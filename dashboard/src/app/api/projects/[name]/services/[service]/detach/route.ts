import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import {
  detachServiceViaControlPlane,
  operationHttpStatus,
} from "@/lib/control-plane-client";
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
  { params }: { params: Promise<{ name: string; service: string }> }
) {
  const { name: projectName, service } = await params;
  const requesterId = getRequesterId(request.headers);
  const identity = await requireIdentity(request);

  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("service:detach", identity.roles)) {
    auditAction({
      action: "project:detach-service",
      appName: `${projectName}/${service}`,
      requesterId,
      outcome: "forbidden",
    });
    return NextResponse.json(forbiddenActionResponse("service:detach", identity.roles), {
      status: 403,
    });
  }

  if (!checkRateLimit("service:detach", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();
  const { appName } = body as { appName: string };

  if (!appName) {
    return NextResponse.json({ error: "appName is required" }, { status: 400 });
  }

  try {
    const result = await detachServiceViaControlPlane(projectName, service, { appName });
    if (!result) {
      const message = "Control-plane unavailable for detach service";
      auditAction({
        action: "project:detach-service",
        appName: `${projectName}/${service} -> ${appName}`,
        requesterId,
        outcome: "error",
        detail: message,
      });
      return NextResponse.json({ error: message, source: "control-plane" }, { status: 503 });
    }
    if (!result.success) {
      auditAction({
        action: "project:detach-service",
        appName: `${projectName}/${service} -> ${appName}`,
        requesterId,
        outcome: "error",
        detail: JSON.stringify(result),
      });
      return NextResponse.json(result, { status: 400 });
    }

    auditAction({
      action: "project:detach-service",
      appName: `${projectName}/${service} -> ${appName}`,
      requesterId,
      outcome: "success",
    });

    return NextResponse.json(result, { status: operationHttpStatus(result) });
  } catch (err) {
    const refused = controlPlaneRefusal(err);
    if (refused) return refused;
    const errorMessage = err instanceof Error ? err.message : "Failed to detach service";
    auditAction({
      action: "project:detach-service",
      appName: `${projectName}/${service} -> ${appName}`,
      requesterId,
      outcome: "error",
      detail: errorMessage,
    });
    return NextResponse.json(
      { error: errorMessage },
      { status: 500 }
    );
  }
}
