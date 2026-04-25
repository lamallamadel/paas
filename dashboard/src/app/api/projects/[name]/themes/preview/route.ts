import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { authEnabled } from "@/lib/auth-enabled";
import { getKeycloakThemePreview } from "@/lib/keycloak-theme-preview";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  if (authEnabled) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const body = await request.json().catch(() => ({} as { appName?: string }));

  try {
    const preview = getKeycloakThemePreview(name, {
      appName: typeof body.appName === "string" ? body.appName : null,
    });

    return NextResponse.json(preview);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to render theme preview";

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
