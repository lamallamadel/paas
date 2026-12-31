import { NextResponse, type NextRequest } from "next/server";
import { auditAction, canPerformAction, checkRateLimit, forbiddenActionResponse, getRequesterId } from "@/lib/action-guard";
import {
  listMembersViaControlPlane,
  removeMemberViaControlPlane,
  setMemberViaControlPlane,
  type ProjectMember,
} from "@/lib/control-plane-client";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import { requireIdentity } from "@/lib/require-identity";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ name: string }> };
type Answer = { members: ProjectMember[] } | null;

async function answer(
  request: NextRequest,
  { params }: Context,
  action: "project:read" | "members:manage",
  call: (project: string) => Promise<Answer>
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;
  const identity = await requireIdentity(request);
  if (!identity.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canPerformAction(action, identity.roles)) {
    return NextResponse.json(forbiddenActionResponse(action, identity.roles), { status: 403 });
  }
  const requesterId = getRequesterId(request.headers);
  const change = action === "members:manage";
  if (change && !checkRateLimit("members", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }
  const audit = (outcome: "success" | "error") =>
    change && auditAction({ action: `members-${request.method}`, appName: name, requesterId, outcome });
  try {
    const result = await call(name);
    if (!result) throw new Error("control-plane unavailable");
    audit("success");
    return NextResponse.json({ members: result.members });
  } catch (error) {
    audit("error");
    return controlPlaneRefusal(error) ?? NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
  }
}

export async function GET(request: NextRequest, context: Context) {
  return answer(request, context, "project:read", listMembersViaControlPlane);
}

export async function POST(request: NextRequest, context: Context) {
  const body = await request.json().catch(() => null);
  return answer(request, context, "members:manage", (project) =>
    setMemberViaControlPlane(project, body?.login, body?.role)
  );
}

export async function DELETE(request: NextRequest, context: Context) {
  const body = await request.json().catch(() => null);
  return answer(request, context, "members:manage", (project) => removeMemberViaControlPlane(project, body?.id));
}
