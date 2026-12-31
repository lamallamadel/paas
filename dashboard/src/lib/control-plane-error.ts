import { NextResponse } from "next/server";

/** The refusal of the control plane, as it is. Null for a failure, which each route explains. */
export function controlPlaneRefusal(error: unknown): NextResponse | null {
  const [, status, body] = /HTTP (400|403|404|409): ([\s\S]*)$/.exec(error instanceof Error ? error.message : "") ?? [];
  if (!status) return null;
  try {
    return NextResponse.json({ error: String(JSON.parse(body).error) }, { status: Number(status) });
  } catch {
    return null;
  }
}
