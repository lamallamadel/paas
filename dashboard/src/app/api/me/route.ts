import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request, {
    allowCookie: true,
    allowOidcBearer: true,
    allowStaticToken: true,
  });

  if (!identity.authenticated) {
    return NextResponse.json(identity, { status: 401 });
  }

  return NextResponse.json(identity);
}
