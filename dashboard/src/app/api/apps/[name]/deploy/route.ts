import { NextResponse } from "next/server";
import { deployApp } from "@/lib/paas-cli";
import { auditAction, checkRateLimit, getRequesterId } from "@/lib/action-guard";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const requesterId = getRequesterId(request.headers);

  if (!checkRateLimit("deploy", requesterId)) {
    auditAction({
      action: "deploy",
      appName: name,
      requesterId,
      outcome: "rate_limited",
    });
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const output = deployApp(name);
    auditAction({
      action: "deploy",
      appName: name,
      requesterId,
      outcome: "success",
      detail: output.split("\n").slice(-3).join(" | "),
    });
    return NextResponse.json({ success: true, output });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Deploy failed";
    auditAction({
      action: "deploy",
      appName: name,
      requesterId,
      outcome: "error",
      detail: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
