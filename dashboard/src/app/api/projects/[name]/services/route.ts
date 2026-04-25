import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { addService } from "@/lib/paas-cli";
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
  { params }: { params: Promise<{ name: string }> }
) {
  const { name: projectName } = await params;
  const requesterId = getRequesterId(request.headers);

  if (authEnabled) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canPerformAction("create", token.roles)) {
      auditAction({
        action: "project:add-service",
        appName: `${projectName}/service`,
        requesterId,
        outcome: "forbidden",
      });
      return NextResponse.json(forbiddenActionResponse("create", token.roles), {
        status: 403,
      });
    }
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("create", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();
  const { serviceType, mode, options } = body as {
    serviceType: string;
    mode: string;
    options?: string[];
  };

  if (!serviceType || !mode) {
    return NextResponse.json(
      { error: "serviceType and mode are required" },
      { status: 400 }
    );
  }

  try {
    const result = addService(projectName, serviceType, mode, options);
    if (!result.success) {
      auditAction({
        action: "project:add-service",
        appName: `${projectName}/${serviceType}`,
        requesterId,
        outcome: "error",
        detail: JSON.stringify(result),
      });
      return NextResponse.json(result, { status: 400 });
    }

    auditAction({
      action: "project:add-service",
      appName: `${projectName}/${serviceType}`,
      requesterId,
      outcome: "success",
    });

    return NextResponse.json(result);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Failed to add service";
    auditAction({
      action: "project:add-service",
      appName: `${projectName}/${serviceType}`,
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
