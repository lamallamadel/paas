import { NextResponse, type NextRequest } from "next/server";
import { auditAction, canPerformAction, checkRateLimit, forbiddenActionResponse, getRequesterId } from "@/lib/action-guard";
import { createHookViaControlPlane, deleteHookViaControlPlane, getHookViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ name: string }> };

async function refusal(request: NextRequest, name: string, action: "get" | "hook") {
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;
  const identity = await requireIdentity(request);
  if (!identity.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canPerformAction(action, identity.roles)) {
    return NextResponse.json(forbiddenActionResponse(action, identity.roles), { status: 403 });
  }
  return null;
}

export async function GET(request: NextRequest, { params }: Context) {
  const { name } = await params;
  const refused = await refusal(request, name, "get");
  if (refused) return refused;
  const result = await getHookViaControlPlane(name).catch(() => null);
  return result
    ? NextResponse.json(result)
    : NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
}

async function change(request: NextRequest, { params }: Context, kind: "create" | "delete") {
  const { name } = await params;
  const refused = await refusal(request, name, "hook");
  if (refused) return refused;

  const requesterId = getRequesterId(request.headers);
  if (!checkRateLimit("hook", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }
  const audit = (outcome: "success" | "error") =>
    auditAction({ action: `hook-${kind}`, appName: name, requesterId, outcome });
  try {
    const result = await (kind === "create" ? createHookViaControlPlane(name) : deleteHookViaControlPlane(name));
    if (!result) throw new Error("control-plane unavailable");
    audit("success");
    // The answer to a creation holds the secret, which is never shown again.
    return NextResponse.json(result, {
      status: kind === "create" ? 201 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const refused = controlPlaneRefusal(error);
    if (refused) return refused;
    audit("error");
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 500 });
  }
}

export async function POST(request: NextRequest, context: Context) {
  return change(request, context, "create");
}

export async function DELETE(request: NextRequest, context: Context) {
  return change(request, context, "delete");
}
