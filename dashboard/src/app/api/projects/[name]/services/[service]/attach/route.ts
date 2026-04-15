import { NextResponse } from "next/server";
import { attachService } from "@/lib/paas-cli";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ name: string; service: string }> }
) {
  const { name, service } = await params;
  const body = await request.json();
  const { appName, alias } = body as { appName: string; alias?: string };

  if (!appName) {
    return NextResponse.json({ error: "appName is required" }, { status: 400 });
  }

  try {
    const result = attachService(name, service, appName, alias);
    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to attach service" },
      { status: 500 }
    );
  }
}
