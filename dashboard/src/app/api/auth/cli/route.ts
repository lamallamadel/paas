import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Public: tells the CLI where people sign in. */
export async function GET() {
  const issuer = process.env.KEYCLOAK_ISSUER;
  if (!issuer) return NextResponse.json({ error: "Login is not configured" }, { status: 404 });
  return NextResponse.json({ issuer, clientId: "paas-cli" });
}
