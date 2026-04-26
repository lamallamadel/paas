import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import fs from "fs";
import os from "os";
import path from "path";
import { buildContractYaml, type ContractDraftInput } from "@/lib/contract-draft";
import { validateContractViaControlPlane } from "@/lib/control-plane-client";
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
  const yaml = buildContractYaml(body);

  try {
    const controlPlaneResult = await validateContractViaControlPlane({
      kind: "app",
      yaml,
    });

    if (controlPlaneResult) {
      return NextResponse.json({
        ...controlPlaneResult,
        yaml,
        validationSource: "control-plane",
      });
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "control-plane validation failed";

    const legacy = validateDraftLocally(body, yaml);
    return NextResponse.json({
      ...legacy,
      warnings: [`Control-plane unavailable, used legacy validator: ${message}`],
      yaml,
      validationSource: "legacy-fallback",
    });
  }

  const result = validateDraftLocally(body, yaml);
  return NextResponse.json({
    ...result,
    yaml,
    validationSource: "legacy",
  });
}

function validateDraftLocally(body: ContractDraftInput, yaml: string) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-contract-"));
  const tempFile = path.join(tempDir, `${body.name || "draft"}.app.yaml`);

  try {
    fs.writeFileSync(tempFile, yaml, "utf-8");
    return validateAppContractFile(tempFile);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
