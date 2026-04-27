import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { getServiceInfoViaControlPlane, removeServiceViaControlPlane } from "@/lib/control-plane-client";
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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; service: string }> }
) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { name, service } = await params;
  try {
    const info = await getServiceInfoViaControlPlane(name, service);
    if (!info) {
      return NextResponse.json(
        { error: "Control-plane unavailable for service info", source: "control-plane" },
        { status: 503 }
      );
    }
    return NextResponse.json(info);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to get service info" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ name: string; service: string }> }
) {
  const { name: projectName, service } = await params;
  const requesterId = getRequesterId(request.headers);
  const identity = await requireIdentity(request);

  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("destroy", identity.roles)) {
    auditAction({
      action: "project:remove-service",
      appName: `${projectName}/${service}`,
      requesterId,
      outcome: "forbidden",
    });
    return NextResponse.json(forbiddenActionResponse("destroy", identity.roles), {
      status: 403,
    });
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("destroy", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const result = await removeServiceViaControlPlane(projectName, service);
    if (!result) {
      const message = "Control-plane unavailable for remove service";
      auditAction({
        action: "project:remove-service",
        appName: `${projectName}/${service}`,
        requesterId,
        outcome: "error",
        detail: message,
      });
      return NextResponse.json({ error: message, source: "control-plane" }, { status: 503 });
    }
    if (!result.success) {
      auditAction({
        action: "project:remove-service",
        appName: `${projectName}/${service}`,
        requesterId,
        outcome: "error",
        detail: JSON.stringify(result),
      });
      return NextResponse.json(result, { status: 400 });
    }

    auditAction({
      action: "project:remove-service",
      appName: `${projectName}/${service}`,
      requesterId,
      outcome: "success",
    });

    return NextResponse.json(result);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Failed to remove service";
    auditAction({
      action: "project:remove-service",
      appName: `${projectName}/${service}`,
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
