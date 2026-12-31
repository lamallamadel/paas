import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import {
  createProjectViaControlPlane,
  listProjectsViaControlPlane,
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

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("project:read", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("project:read", identity.roles), { status: 403 });
  }

  try {
    const controlPlaneResult = await listProjectsViaControlPlane();
    if (!controlPlaneResult) {
      return NextResponse.json(
        { error: "Control-plane unavailable for project list", source: "control-plane" },
        { status: 503 }
      );
    }
    return NextResponse.json(controlPlaneResult);
  } catch (error) {
    const refused = controlPlaneRefusal(error);
    if (refused) return refused;
    const message =
      error instanceof Error ? error.message : "Failed to list projects";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const requesterId = getRequesterId(request.headers);
  const identity = await requireIdentity(request);

  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("project:create", identity.roles)) {
    auditAction({
      action: "project:create",
      appName: "<new-project>",
      requesterId,
      outcome: "forbidden",
      detail: JSON.stringify(forbiddenActionResponse("project:create", identity.roles)),
    });
    return NextResponse.json(forbiddenActionResponse("project:create", identity.roles), {
      status: 403,
    });
  }

  if (!checkRateLimit("project:create", requesterId)) {
    auditAction({
      action: "project:create",
      appName: "<new-project>",
      requesterId,
      outcome: "rate_limited",
    });
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();
  const { name, profile } = body;

  if (!name || typeof name !== "string") {
    return NextResponse.json(
      { error: "name is required" },
      { status: 400 }
    );
  }

  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
    return NextResponse.json(
      { error: "Invalid project name: lowercase letters, digits, dashes only" },
      { status: 400 }
    );
  }

  let result: unknown;
  try {
    result = await createProjectViaControlPlane({ name, profile });
    if (!result) {
      const message = "Control-plane unavailable for project create";
      auditAction({
        action: "project:create",
        appName: name,
        requesterId,
        outcome: "error",
        detail: message,
      });
      return NextResponse.json({ error: message, source: "control-plane" }, { status: 503 });
    }
  } catch (error) {
    const refused = controlPlaneRefusal(error);
    if (refused) return refused;
    const errorMessage =
      error instanceof Error ? error.message : "Failed to create project";

    auditAction({
      action: "project:create",
      appName: name,
      requesterId,
      outcome: "error",
      detail: errorMessage,
    });

    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }

  auditAction({
    action: "project:create",
    appName: name,
    requesterId,
    outcome: "success",
  });

  return NextResponse.json(result, { status: operationHttpStatus(result, 201) });
}
