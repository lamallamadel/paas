import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { getServiceInfo, removeService } from "@/lib/paas-cli";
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

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string; service: string }> }
) {
  const { name, service } = await params;
  try {
    const info = getServiceInfo(name, service);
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

  if (authEnabled) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canPerformAction("destroy", token.roles)) {
      auditAction({
        action: "project:remove-service",
        appName: `${projectName}/${service}`,
        requesterId,
        outcome: "forbidden",
      });
      return NextResponse.json(forbiddenActionResponse("destroy", token.roles), {
        status: 403,
      });
    }
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("destroy", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const result = removeService(projectName, service);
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
