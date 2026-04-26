import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { readOnlyErrorResponse } from "@/lib/read-only";
import { isReadOnlyMode } from "@/lib/runtime-config";
import { kubectlJson } from "@/lib/kubectl";
import { restartPlatformDeploymentViaControlPlane } from "@/lib/control-plane-client";
import { writeAuditLog } from "@/lib/audit-log";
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

  if (!canPerformAction("restart", identity.roles)) {
    auditAction({
      action: "platform-restart",
      appName: "<platform>",
      requesterId,
      outcome: "forbidden",
      detail: JSON.stringify(forbiddenActionResponse("restart", identity.roles)),
    });
    return NextResponse.json(forbiddenActionResponse("restart", identity.roles), {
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
  if (controlPlaneResult) {
    return NextResponse.json(controlPlaneResult);
  }

  if (dryRun) {
    return NextResponse.json({
      status: "ok",
      message: `dry-run restart for ${name}`,
    });
  }

  try {
    kubectlJson<unknown>([
      "rollout",
      "restart",
      "deployment",
      name,
      "-o",
      "json",
    ]);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    writeAuditLog({
      action: "restart",
      target: name,
      status: "failure",
      detail,
    });
    return NextResponse.json(
      { error: "restart failed", detail },
      { status: 500 }
    );
  }

  writeAuditLog({
    action: "restart",
    target: name,
    status: "success",
  });

  return NextResponse.json({
    status: "ok",
    message: `restart triggered for ${name}`,
  });
}
