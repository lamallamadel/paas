import { timingSafeEqual } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { authEnabled } from "@/lib/auth-enabled";
import { getPermissionsForRoles, normalizeRoles, type PlatformRole } from "@/lib/permissions";
import { getKeycloakBearerIdentity } from "@/lib/keycloak-bearer";

export const dynamic = "force-dynamic";

function getBearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (!header) {
    return null;
  }

  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return null;
  }

  return token.trim();
}

function safeTokenEquals(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);

  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(actualBuffer, expectedBuffer);
}

function bearerContext(request: NextRequest) {
  const expected = process.env.PAAS_API_TOKEN;
  if (!expected) {
    return null;
  }

  const actual = getBearerToken(request);
  if (!actual || !safeTokenEquals(actual, expected)) {
    return null;
  }

  const roles: PlatformRole[] = ["platform-admin"];
  const permissions = getPermissionsForRoles(roles);

  return {
    authenticated: true,
    authEnabled: true,
    mode: "bearer",
    user: {
      name: "paas-api-token",
      email: null,
      sub: "paas-api-token",
    },
    roles,
    permissions,
  };
}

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

  const bearer = bearerContext(request);
  if (bearer) {
    return NextResponse.json(bearer);
  }

  const oidcBearer = await getKeycloakBearerIdentity(
    request.headers.get("authorization")
  );
  if (oidcBearer) {
    return NextResponse.json(oidcBearer);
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
