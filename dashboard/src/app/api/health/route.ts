import { NextResponse } from "next/server";
import { dashboardMode } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ ok: true, mode: dashboardMode });
}
