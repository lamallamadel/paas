import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { invalidAppNameResponse } from "@/lib/validate-name";
import { getAppInfoViaControlPlane, validateContractViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("validate", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("validate", identity.roles), { status: 403 });
  }

  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;
  const appInfo = await getAppInfoViaControlPlane(name);
  if (!appInfo) {
    return NextResponse.json(
      { error: "Control-plane unavailable for app lookup", source: "control-plane" },
      { status: 503 }
    );
  }

  const appInfoRecord = appInfo as unknown as Record<string, unknown>;
  const contractPath =
    typeof appInfoRecord.contractPath === "string"
      ? appInfoRecord.contractPath
      : "";

  if (!contractPath) {
    return NextResponse.json(
      { error: "App contract path not available from control-plane", source: "control-plane" },
      { status: 404 }
    );
  }

  const validation = await validateContractViaControlPlane({
    kind: "app",
    path: contractPath,
  });

  if (!validation) {
    return NextResponse.json(
      { error: "Control-plane unavailable for app validation", source: "control-plane" },
      { status: 503 }
    );
  }

  return NextResponse.json(validation);
}
