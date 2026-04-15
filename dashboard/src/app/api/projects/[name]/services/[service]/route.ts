import { NextResponse } from "next/server";
import { getServiceInfo, removeService } from "@/lib/paas-cli";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string; service: string }> }
) {
  const { name, service } = await params;
  try {
    const info = getServiceInfo(name, service);
    return NextResponse.json(info);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to get service info" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ name: string; service: string }> }
) {
  const { name, service } = await params;
  try {
    const result = removeService(name, service);
    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to remove service" },
      { status: 500 }
    );
  }
}
