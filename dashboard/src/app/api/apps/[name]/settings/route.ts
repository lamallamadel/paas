import { NextResponse, type NextRequest } from "next/server";
import { auditAction, canPerformAction, checkRateLimit, forbiddenActionResponse, getRequesterId } from "@/lib/action-guard";
import { changeSettingsViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

/** The status and the message of the control plane, without anything from the request. */
function refusal(error: unknown) {
  const [, status, body] = /HTTP (\d{3}): ([\s\S]*)$/.exec(error instanceof Error ? error.message : "") ?? [];
  try {
    const { error: message, code } = JSON.parse(body);
    return NextResponse.json({ error: String(message), code }, { status: Number(status) });
  } catch {
    return NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;
  const identity = await requireIdentity(request);
  if (!identity.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canPerformAction("settings", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("settings", identity.roles), { status: 403 });
  }
  const requesterId = getRequesterId(request.headers);
  if (!checkRateLimit("settings", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }
  const changes = await request.json().catch(() => null);
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const audit = (outcome: "success" | "error") => auditAction({ action: "settings", appName: name, requesterId, outcome });
  try {
    const result = await changeSettingsViaControlPlane(name, changes);
    if (!result) throw new Error("control-plane unavailable");
    audit("success");
    return NextResponse.json({ name: result.name, changed: result.changed });
  } catch (error) {
    audit("error");
    return refusal(error);
  }
}
