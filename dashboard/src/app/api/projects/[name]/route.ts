import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import {
  deleteProjectViaControlPlane,
  getProjectInfoViaControlPlane,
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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("project:read", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("project:read", identity.roles), { status: 403 });
  }

  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;
  try {
    const controlPlaneResult = await getProjectInfoViaControlPlane(name);
    if (!controlPlaneResult) {
      return NextResponse.json(
        { error: "Control-plane unavailable for project info", source: "control-plane" },
        { status: 503 }
      );
    }
    return NextResponse.json(controlPlaneResult);
  } catch (error) {
    const refused = controlPlaneRefusal(error);
    if (refused) return refused;
    if (error instanceof Error && error.message.includes("HTTP 404")) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load project details" },
      { status: 500 }
    );
  }
}

export async function DELETE(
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

  if (!canPerformAction("project:delete", identity.roles)) {
    auditAction({
      action: "project:delete",
      appName: name,
      requesterId,
      outcome: "forbidden",
      detail: JSON.stringify(forbiddenActionResponse("project:delete", identity.roles)),
    });
    return NextResponse.json(forbiddenActionResponse("project:delete", identity.roles), {
      status: 403,
    });
  }

  if (!checkRateLimit("project:delete", requesterId)) {
    auditAction({
      action: "project:delete",
      appName: name,
      requesterId,
      outcome: "rate_limited",
    });
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request
    .json()
    .catch(() => ({} as { confirmName?: string; purge?: boolean }));
  if (body.confirmName !== name) {
    return NextResponse.json(
      { error: "Confirmation name does not match" },
      { status: 400 }
    );
  }

  try {
    const result = await deleteProjectViaControlPlane(name, { purge: body.purge === true });
    if (!result) {
      const message = "Control-plane unavailable for project delete";
      auditAction({
        action: "project:delete",
        appName: name,
        requesterId,
        outcome: "error",
        detail: message,
      });
      return NextResponse.json({ error: message, source: "control-plane" }, { status: 503 });
    }
    auditAction({
      action: "project:delete",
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
    const message = error instanceof Error ? error.message : "Delete failed";
    auditAction({
      action: "project:delete",
      appName: name,
      requesterId,
      outcome: "error",
      detail: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
