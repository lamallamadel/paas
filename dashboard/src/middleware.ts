import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import {
  authEnabled,
  authMisconfigured,
  getAuthMisconfigurationMessage,
} from "@/lib/auth-enabled";
import { sessionExpired } from "@/lib/session-age";

const PUBLIC_PREFIXES = ["/api/health", "/api/me", "/api/auth", "/api/hooks/", "/_next", "/favicon.ico", "/login"];

export async function middleware(request: NextRequest) {
  if (PUBLIC_PREFIXES.some((prefix) => request.nextUrl.pathname.startsWith(prefix))) {
    return NextResponse.next();
  }

  if (authMisconfigured) {
    return NextResponse.json(
      {
        error: "Auth misconfigured",
        detail: getAuthMisconfigurationMessage(),
      },
      { status: 503 }
    );
  }

  if (!authEnabled) {
    return NextResponse.next();
  }

  // The CLI has no cookie: each API route checks its Keycloak token (see cli-access.test.ts).
  if (request.nextUrl.pathname.startsWith("/api/") && /^bearer /i.test(request.headers.get("authorization") ?? "")) {
    return NextResponse.next();
  }

  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
  });

  if (token && !sessionExpired(token)) {
    return NextResponse.next();
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set(
    "callbackUrl",
    `${request.nextUrl.pathname}${request.nextUrl.search}`
  );
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
