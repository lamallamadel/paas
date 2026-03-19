import { NextResponse } from "next/server";
import { deleteApp, getAppInfo } from "@/lib/paas-cli";
import { auditAction, checkRateLimit, getRequesterId } from "@/lib/action-guard";
import { readOnlyErrorResponse } from "@/lib/read-only";
import { isReadOnlyMode } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  try {
    return NextResponse.json(getAppInfo(name));
  } catch {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const requesterId = getRequesterId(request.headers);

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("delete", requesterId)) {
    auditAction({
      action: "delete",
      appName: name,
      requesterId,
      outcome: "rate_limited",
    });
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  if (body.confirmName !== name) {
    return NextResponse.json(
      { error: "Confirmation name does not match" },
      { status: 400 }
    );
  }

  try {
    const output = deleteApp(name, { purge: body.purge === true });
    auditAction({
      action: "delete",
      appName: name,
      requesterId,
      outcome: "success",
      detail: output.split("\n").slice(-3).join(" | "),
    });
    return NextResponse.json({ success: true, output });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Delete failed";
    auditAction({
      action: "delete",
      appName: name,
      requesterId,
      outcome: "error",
      detail: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
