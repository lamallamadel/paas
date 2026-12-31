import { createHmac } from "crypto";
import { headers } from "next/headers";
import { NextRequest } from "next/server";

import { requireIdentity } from "@/lib/require-identity";

// Must match control-plane/src/paas_control_plane/auth.py.
const KEY_CONTEXT = "paas-control-plane-auth-v1";
const TTL_SECONDS = 60;

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/**
 * Credentials for a control-plane call, signed for the user of the current
 * request. Without a verified user the call is sent bare and gets a 401.
 */
export async function controlPlaneAuthHeaders(): Promise<Record<string, string>> {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) {
    return {};
  }

  const request = new NextRequest("http://dashboard.internal/", {
    headers: new Headers(await headers()),
  });
  const identity = await requireIdentity(request);
  const subject = identity.user?.sub ?? identity.user?.email;
  if (!identity.authenticated || !subject) {
    return {};
  }

  const issuedAt = Math.floor(Date.now() / 1000);
  const signingInput = [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({
      iss: "paas-dashboard",
      aud: "paas-control-plane",
      sub: subject,
      name: identity.user?.name ?? null,
      login: identity.user?.login ?? null,
      roles: identity.roles,
      iat: issuedAt,
      exp: issuedAt + TTL_SECONDS,
    }),
  ].join(".");
  const key = createHmac("sha256", secret).update(KEY_CONTEXT).digest();
  const signature = createHmac("sha256", key).update(signingInput).digest("base64url");

  return { Authorization: `Bearer ${signingInput}.${signature}` };
}
