import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { attachService } from "@/lib/paas-cli";
import { authEnabled } from "@/lib/auth-enabled";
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

  if (authEnabled) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canPerformAction("update", token.roles)) {
      auditAction({
        action: "project:attach-service",
        appName: `${projectName}/${service}`,
        requesterId,
        outcome: "forbidden",
      });
      return NextResponse.json(forbiddenActionResponse("update", token.roles), {
        status: 403,
      });
    }
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("update", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();
  const { appName, alias, theme } = body as { appName: string; alias?: string; theme?: { login?: string; account?: string; email?: string } };

  if (!appName) {
    return NextResponse.json({ error: "appName is required" }, { status: 400 });
  }

  try {
    const result = attachService(projectName, service, appName, alias, theme);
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
