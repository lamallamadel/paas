import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit, getRequesterId } from "@/lib/action-guard";
import { forwardHookCall } from "@/lib/control-plane-client";
import { invalidAppNameResponse } from "@/lib/validate-name";

export const dynamic = "force-dynamic";

// Same limit as control-plane/src/paas_control_plane/app_hooks.py.
const MAX_BODY = 5 * 1024 * 1024;
const FORWARDED = ["x-hub-signature-256", "x-paas-signature", "x-paas-timestamp"];

const refuse = (status: number, error: string) => NextResponse.json({ success: false, error }, { status });

async function readBody(request: NextRequest): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Open to the Internet, for GitHub and other CIs. The dashboard only passes the call on:
 * the control plane checks the signature of the body, and decides.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const headers = Object.fromEntries(
    FORWARDED.flatMap((header) => {
      const value = request.headers.get(header);
      return value ? [[header, value]] : [];
    })
  );
  if (!headers["x-hub-signature-256"] && !headers["x-paas-signature"]) return refuse(401, "invalid signature");
  if (!checkRateLimit(`hook-call:${name}`, getRequesterId(request.headers))) return refuse(429, "too many calls");

  const body = await readBody(request);
  if (!body) return refuse(413, "the body is too large");

  try {
    const { status, payload } = await forwardHookCall(name, body, headers);
    return NextResponse.json(payload, { status });
  } catch (error) {
    console.error("deployment call not forwarded", name, error);
    return refuse(503, "the platform is unavailable, send this call again later");
  }
}
