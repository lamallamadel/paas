import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import { invalidAppNameResponse } from "@/lib/validate-name";
import { getProjectThemePreviewViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({} as { appName?: string }));

  try {
    const appName = typeof body.appName === "string" ? body.appName : null;
    const controlPlanePreview = await getProjectThemePreviewViaControlPlane(name, { appName });

    if (!controlPlanePreview) {
      return NextResponse.json(
        {
          error: "No control-plane configured. Set CONTROL_PLANE_URL to enable theme preview.",
        },
        { status: 503 }
      );
    }

    return NextResponse.json(controlPlanePreview);
  } catch (error) {
    const refused = controlPlaneRefusal(error);
    if (refused) return refused;
    const message =
      error instanceof Error ? error.message : "Failed to render theme preview through control-plane";

    return NextResponse.json(
      {
        error: "Control-plane unavailable — theme preview is not possible.",
        detail: message,
      },
      { status: 503 }
    );
  }
}
