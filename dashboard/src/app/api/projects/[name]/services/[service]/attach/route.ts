import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { attachServiceViaControlPlane } from "@/lib/control-plane-client";
import {
  auditAction,
  canPerformAction,
  checkRateLimit,
  forbiddenActionResponse,
  getRequesterId,
} from "@/lib/action-guard";
import { isReadOnlyMode } from "@/lib/runtime-config";
import { readOnlyErrorResponse } from "@/lib/read-only";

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

  if (!canPerformAction("update", identity.roles)) {
    auditAction({
      action: "project:attach-service",
      appName: `${projectName}/${service}`,
      requesterId,
      outcome: "forbidden",
    });
    return NextResponse.json(forbiddenActionResponse("update", identity.roles), {
      status: 403,
    });
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("update", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();
  const { appName, alias, theme } = body as { appName: string; alias?: string; theme?: { login?: string } };

  if (!appName) {
    return NextResponse.json({ error: "appName is required" }, { status: 400 });
  }

  try {
    const result = await attachServiceViaControlPlane(projectName, service, { appName, alias, theme });
    if (!result) {
      const message = "Control-plane unavailable for attach service";
      auditAction({
        action: "project:attach-service",
        appName: `${projectName}/${service} -> ${appName}`,
        requesterId,
        outcome: "error",
        detail: message,
      });
      return NextResponse.json({ error: message, source: "control-plane" }, { status: 503 });
    }
    if (!result.success) {
      auditAction({
        action: "project:attach-service",
        appName: `${projectName}/${service} -> ${appName}`,
        requesterId,
        outcome: "error",
        detail: JSON.stringify(result),
      });
      return NextResponse.json(result, { status: 400 });
    }

    auditAction({
      action: "project:attach-service",
      appName: `${projectName}/${service} -> ${appName}`,
      requesterId,
      outcome: "success",
    });

    return NextResponse.json(result);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Failed to attach service";
    auditAction({
      action: "project:attach-service",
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
