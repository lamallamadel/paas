import { NextResponse } from "next/server";
import { detachService } from "@/lib/paas-cli";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ name: string; service: string }> }
) {
  const { name, service } = await params;
  const body = await request.json();
  const { appName } = body as { appName: string };

  if (!appName) {
    return NextResponse.json({ error: "appName is required" }, { status: 400 });
  }

  try {
    const result = detachService(name, service, appName);
    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to detach service" },
      { status: 500 }
    );
  }
}
