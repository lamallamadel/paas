import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import fs from "fs";
import os from "os";
import path from "path";
import { buildContractYaml, type ContractDraftInput } from "@/lib/contract-draft";
import { validateAppContractFile } from "@/lib/contract-validator";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("create", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("create", identity.roles), { status: 403 });
  }


  const body = (await request.json()) as ContractDraftInput;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-contract-"));
  const tempFile = path.join(tempDir, `${body.name || "draft"}.app.yaml`);

  try {
    const yaml = buildContractYaml(body);
    fs.writeFileSync(tempFile, yaml, "utf-8");

    const result = validateAppContractFile(tempFile);
    return NextResponse.json({ ...result, yaml });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
