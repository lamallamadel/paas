import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { listProjects } from "@/lib/paas-cli";
import { readOnlyErrorResponse } from "@/lib/read-only";
import { isReadOnlyMode } from "@/lib/runtime-config";
import {
  auditAction,
  canPerformAction,
  checkRateLimit,
  forbiddenActionResponse,
  getRequesterId,
} from "@/lib/action-guard";
import { authEnabled } from "@/lib/auth-enabled";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(listProjects());
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to list projects";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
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
        action: "project:create",
        appName: "<new-project>",
        requesterId,
        outcome: "forbidden",
        detail: JSON.stringify(forbiddenActionResponse("create", token.roles)),
      });
      return NextResponse.json(forbiddenActionResponse("create", token.roles), {
        status: 403,
      });
    }
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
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

  // Use paas.sh project create
  const { createProject } = await import("@/lib/paas-cli");

  let result;
  try {
    result = createProject(name, profile);
  } catch (error) {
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

  return NextResponse.json(result);
}
