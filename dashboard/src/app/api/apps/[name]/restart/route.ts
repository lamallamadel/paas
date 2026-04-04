import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { restartApp } from "@/lib/paas-cli";
import { invalidAppNameResponse } from "@/lib/validate-name";
import {
  auditAction,
  canPerformAction,
  checkRateLimit,
  forbiddenActionResponse,
  getRequesterId,
} from "@/lib/action-guard";
import { readOnlyErrorResponse } from "@/lib/read-only";
import { isReadOnlyMode } from "@/lib/runtime-config";
import { authEnabled } from "@/lib/auth-enabled";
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
    return NextResponse.json(selfDeployErrorResponse("restart"), { status: 409 });
  }

  const requesterId = getRequesterId(request.headers);

  if (authEnabled) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canPerformAction("restart", token.roles)) {
      auditAction({
        action: "restart",
        appName: name,
        requesterId,
        outcome: "forbidden",
        detail: JSON.stringify(forbiddenActionResponse("restart", token.roles)),
      });
      return NextResponse.json(forbiddenActionResponse("restart", token.roles), {
        status: 403,
      });
    }
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("restart", requesterId)) {
    auditAction({
      action: "restart",
      appName: name,
      requesterId,
      outcome: "rate_limited",
    });
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const result = restartApp(name);
    auditAction({
      action: "restart",
      appName: name,
      requesterId,
      outcome: result.success ? "success" : "error",
      detail: result.output.split("\n").slice(-3).join(" | "),
    });
    if (!result.success) {
      return NextResponse.json(result, { status: 500 });
    }
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Restart failed";
    auditAction({
      action: "restart",
      appName: name,
      requesterId,
      outcome: "error",
      detail: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
