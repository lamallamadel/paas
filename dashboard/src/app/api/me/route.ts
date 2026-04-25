import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { authEnabled } from "@/lib/auth-enabled";
import { getPermissionsForRoles, normalizeRoles } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!authEnabled) {
    return NextResponse.json({
      authenticated: false,
      authEnabled: false,
      mode: "disabled",
      roles: [],
      permissions: [],
    });
  }

  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
  });

  if (!token) {
    return NextResponse.json(
      {
        authenticated: false,
        authEnabled: true,
        mode: "cookie",
        roles: [],
        permissions: [],
      },
      { status: 401 }
    );
  }

  const roles = normalizeRoles(token.roles);
  const permissions = getPermissionsForRoles(roles);

  return NextResponse.json({
    authenticated: true,
    authEnabled: true,
    mode: "cookie",
    user: {
      name: token.name ?? null,
      email: token.email ?? null,
      sub: token.sub ?? null,
    },
    roles,
    permissions,
  });
}
