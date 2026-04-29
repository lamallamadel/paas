import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { readOnlyErrorResponse } from "@/lib/read-only";
import { isReadOnlyMode } from "@/lib/runtime-config";
import { restartPlatformDeploymentViaControlPlane } from "@/lib/control-plane-client";
import {
  canPerformAction,
  forbiddenActionResponse,
  getRequesterId,
  checkRateLimit,
  auditAction,
} from "@/lib/action-guard";

export async function POST(req: NextRequest) {
  const requesterId = getRequesterId(req.headers);
  const identity = await requireIdentity(req);

  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("platform:restart", identity.roles)) {
    auditAction({
      action: "platform-restart",
      appName: "<platform>",
      requesterId,
      outcome: "forbidden",
      detail: JSON.stringify(forbiddenActionResponse("platform:restart", identity.roles)),
    });
    return NextResponse.json(forbiddenActionResponse("platform:restart", identity.roles), {
      status: 403,
    });
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("restart", requesterId)) {
    auditAction({
      action: "platform-restart",
      appName: "<platform>",
      requesterId,
      outcome: "rate_limited",
    });
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await req.json();
  const name = body?.name;
  const dryRun = body?.dryRun === true;

  if (!name || typeof name !== "string") {
    return NextResponse.json({ error: "missing name" }, { status: 400 });
  }

  const controlPlaneResult = await restartPlatformDeploymentViaControlPlane({ name, dryRun }).catch(() => null);
  if (!controlPlaneResult) {
    auditAction({
      action: "platform-restart",
      appName: name,
      requesterId,
      outcome: "error",
      detail: "control-plane unavailable",
    });
    return NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
  }

  auditAction({
    action: "platform-restart",
    appName: name,
    requesterId,
    outcome: controlPlaneResult.error ? "error" : "success",
    detail: JSON.stringify(controlPlaneResult),
  });

  return NextResponse.json(controlPlaneResult);
}
