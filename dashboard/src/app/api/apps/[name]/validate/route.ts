import { NextResponse } from "next/server";
import { validateContract } from "@/lib/paas-cli";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  try {
    return NextResponse.json(validateContract(name));
  } catch {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }
}
