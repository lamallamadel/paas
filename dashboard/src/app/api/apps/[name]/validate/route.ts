import { NextResponse } from "next/server";
import { getContract } from "@/lib/contracts";
import { validateContract } from "@/lib/paas-cli";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const app = getContract(name);
  if (!app) {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }

  const result = validateContract(app.contractPath);
  return NextResponse.json(result);
}
