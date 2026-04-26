import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { getKeycloakThemePreview } from "@/lib/keycloak-theme-preview";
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
    const controlPlanePreview = await getProjectThemePreviewViaControlPlane(name, { appName }).catch(() => null);
    if (controlPlanePreview) {
      return NextResponse.json(controlPlanePreview);
    }

    const preview = getKeycloakThemePreview(name, {
      appName,
    });

    return NextResponse.json(preview);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to render theme preview";

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
