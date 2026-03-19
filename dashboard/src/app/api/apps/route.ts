import { NextResponse } from "next/server";
import { listContracts } from "@/lib/contracts";

export const dynamic = "force-dynamic";

export async function GET() {
  const apps = listContracts();
  return NextResponse.json(apps);
}
