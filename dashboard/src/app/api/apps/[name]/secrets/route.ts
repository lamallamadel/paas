import { NextResponse, type NextRequest } from "next/server";
import { auditAction, canPerformAction, checkRateLimit, forbiddenActionResponse, getRequesterId } from "@/lib/action-guard";
import { removeSecretViaControlPlane, setSecretViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ name: string }> };

/** The status and the message of the control plane, without anything from the request. */
function refusal(error: unknown): { status: number; message: string } {
  const [, status, body] = /HTTP (\d{3}): ([\s\S]*)$/.exec(error instanceof Error ? error.message : "") ?? [];
  try {
    return { status: Number(status), message: String(JSON.parse(body).error) };
  } catch {
    return { status: 502, message: "control-plane unavailable" };
  }
}

async function change(request: NextRequest, { params }: Context, kind: "set" | "remove") {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;
  const identity = await requireIdentity(request);
  if (!identity.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canPerformAction("secret", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("secret", identity.roles), { status: 403 });
  }
  const requesterId = getRequesterId(request.headers);
  if (!checkRateLimit("secret", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object") return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });

  const audit = (outcome: "success" | "error") =>
    auditAction({ action: `secret-${kind}`, appName: name, requesterId, outcome });
  try {
    const result = await (kind === "set"
      ? setSecretViaControlPlane(name, input.variable, input.value)
      : removeSecretViaControlPlane(name, input.variable));
    if (!result) throw new Error("control-plane unavailable");
    audit("success");
    return NextResponse.json({ name: result.name, secrets: result.secrets });
  } catch (error) {
    audit("error");
    const { status, message } = refusal(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PUT(request: NextRequest, context: Context) {
  return change(request, context, "set");
}

export async function DELETE(request: NextRequest, context: Context) {
  return change(request, context, "remove");
}
