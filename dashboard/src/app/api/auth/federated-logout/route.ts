import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { authEnabled } from "@/lib/auth-enabled";

const NEXTAUTH_COOKIE_NAMES = [
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
  "next-auth.callback-url",
  "__Secure-next-auth.callback-url",
  "next-auth.csrf-token",
  "__Host-next-auth.csrf-token",
  "next-auth.pkce.code_verifier",
  "__Secure-next-auth.pkce.code_verifier",
  "next-auth.state",
  "__Secure-next-auth.state",
];

function safePostLogoutRedirect(request: NextRequest): string {
  const baseUrl = process.env.NEXTAUTH_URL || request.nextUrl.origin;
  return new URL("/login", baseUrl).toString();
}

function clearNextAuthCookies(response: NextResponse): NextResponse {
  for (const name of NEXTAUTH_COOKIE_NAMES) {
    response.cookies.delete(name);
  }
  return response;
}

function localLogoutRedirect(request: NextRequest): NextResponse {
  return clearNextAuthCookies(
    NextResponse.redirect(safePostLogoutRedirect(request))
  );
}

export async function GET(request: NextRequest) {
  if (!authEnabled) {
    return localLogoutRedirect(request);
  }

  const issuer = process.env.KEYCLOAK_ISSUER;
  if (!issuer) {
    return localLogoutRedirect(request);
  }

  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
  });

  const idToken = typeof token?.idToken === "string" ? token.idToken : undefined;

  // Keycloak rejects RP-initiated logout requests with post_logout_redirect_uri
  // when id_token_hint is missing. This can happen for sessions created before
  // idToken persistence was introduced, or when the token cookie is unavailable.
  // In that case, perform a safe local logout instead of redirecting users to a
  // Keycloak error page.
  if (!idToken) {
    return localLogoutRedirect(request);
  }

  const logoutUrl = new URL(`${issuer}/protocol/openid-connect/logout`);
  logoutUrl.searchParams.set("post_logout_redirect_uri", safePostLogoutRedirect(request));
  logoutUrl.searchParams.set("id_token_hint", idToken);

  return clearNextAuthCookies(NextResponse.redirect(logoutUrl));
}
