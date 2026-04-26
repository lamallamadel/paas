import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { renderContract } from "@/lib/paas-cli";
import { invalidAppNameResponse } from "@/lib/validate-name";
import fs from "fs";
import path from "path";
import { getAppManifestsViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("manifests", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("manifests", identity.roles), { status: 403 });
  }

  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;
  const controlPlaneResult = await getAppManifestsViaControlPlane(name).catch(() => null);
  if (controlPlaneResult) {
    return NextResponse.json(controlPlaneResult);
  }

  let result;
  try {
    result = renderContract(name);
  } catch {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }

  if (!result.outputDir || result.files.length === 0) {
    return NextResponse.json(
      { error: "Failed to render manifests" },
      { status: 500 }
    );
  }

  const manifests: { name: string; content: string }[] = [];
  for (const file of result.files) {
    const filePath = path.join(result.outputDir, file);
    if (fs.existsSync(filePath)) {
      manifests.push({
        name: file,
        content: fs.readFileSync(filePath, "utf-8"),
      });
    }
  }

  return NextResponse.json({ outputDir: result.outputDir, manifests });
}
