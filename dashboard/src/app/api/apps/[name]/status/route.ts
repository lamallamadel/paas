import { NextResponse } from "next/server";
import { getAppStatus } from "@/lib/paas-cli";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;

  try {
    return NextResponse.json(getAppStatus(name));
  } catch {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }
}
