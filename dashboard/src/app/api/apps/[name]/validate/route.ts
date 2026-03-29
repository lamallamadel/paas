import { NextResponse } from "next/server";
import { validateContract } from "@/lib/paas-cli";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;
  try {
    return NextResponse.json(validateContract(name));
  } catch {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }
}
