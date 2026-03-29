import { NextResponse } from "next/server";
import { renderContract } from "@/lib/paas-cli";
import { invalidAppNameResponse } from "@/lib/validate-name";
import fs from "fs";
import path from "path";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;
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
