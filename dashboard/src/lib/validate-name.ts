import { NextResponse } from "next/server";

const APP_NAME_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Validates an app name against DNS label rules.
 * Returns null if valid, or a 400 NextResponse if invalid.
 */
export function invalidAppNameResponse(name: string): NextResponse | null {
  if (!name || !APP_NAME_RE.test(name)) {
    return NextResponse.json(
      { error: "Invalid app name: lowercase letters, digits, dashes only" },
      { status: 400 }
    );
  }
  return null;
}
