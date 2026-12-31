import { timingSafeEqual } from "crypto";
import { type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { authEnabled } from "@/lib/auth-enabled";
import { getPermissionsForRoles, normalizeRoles, type PlatformRole, type PlatformPermission } from "@/lib/permissions";
import { getKeycloakBearerIdentity } from "@/lib/keycloak-bearer";
import { sessionExpired } from "@/lib/session-age";

export interface IdentityContext {
  authenticated: boolean;
  authEnabled: boolean;
  mode: "disabled" | "cookie" | "bearer" | "oidc-bearer" | "none";
  user: {
    name: string | null;
    email: string | null;
    sub: string | null;
    /** Name used to sign in. */
    login?: string | null;
  } | null;
  roles: PlatformRole[];
  permissions: PlatformPermission[];
}

export interface RequireIdentityOptions {
  allowCookie?: boolean;
  allowOidcBearer?: boolean;
  allowStaticToken?: boolean;
}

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

function bearerContext(request: NextRequest): IdentityContext | null {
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

export async function requireIdentity(
  request: NextRequest,
  options: RequireIdentityOptions = { allowCookie: true, allowOidcBearer: true, allowStaticToken: false }
): Promise<IdentityContext> {
  if (!authEnabled) {
    const roles: PlatformRole[] = ["platform-admin"];
    const permissions = getPermissionsForRoles(roles);
    return {
      authenticated: true,
      authEnabled: false,
      mode: "disabled",
      user: {
        name: "anonymous",
        email: "anonymous@local.dev",
        sub: "anonymous",
      },
      roles,
      permissions,
    };
  }

  if (options.allowStaticToken) {
    const staticBearer = bearerContext(request);
    if (staticBearer) {
      return staticBearer;
    }
  }

  if (options.allowOidcBearer) {
    const oidcBearer = await getKeycloakBearerIdentity(
      request.headers.get("authorization")
    );
    if (oidcBearer && oidcBearer.authenticated) {
      return {
        authenticated: true,
        authEnabled: true,
        mode: "oidc-bearer",
        user: oidcBearer.user,
        roles: oidcBearer.roles,
        permissions: oidcBearer.permissions,
      };
    }
  }

  if (options.allowCookie) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });

    if (token && !sessionExpired(token)) {
      const roles = normalizeRoles(token.roles);
      const permissions = getPermissionsForRoles(roles);

      return {
        authenticated: true,
        authEnabled: true,
        mode: "cookie",
        user: {
          name: token.name ?? null,
          email: token.email ?? null,
          sub: token.sub ?? null,
          login: typeof token.login === "string" ? token.login : null,
        },
        roles,
        permissions,
      };
    }
  }

  return {
    authenticated: false,
    authEnabled: true,
    mode: "none",
    user: null,
    roles: [],
    permissions: [],
  };
}
