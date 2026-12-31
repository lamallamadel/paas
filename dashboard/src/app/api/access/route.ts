import { NextResponse, type NextRequest } from "next/server";
import { getAccessViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";

export const dynamic = "force-dynamic";

/** What the person may do: everywhere, or with one app or one project. */
export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const query = request.nextUrl.searchParams;
  const access = await getAccessViaControlPlane({
    app: query.get("app") ?? undefined,
    project: query.get("project") ?? undefined,
  }).catch(() => null);
  if (!access) return NextResponse.json({ error: "control-plane unavailable" }, { status: 502 });
  return NextResponse.json(access);
}
