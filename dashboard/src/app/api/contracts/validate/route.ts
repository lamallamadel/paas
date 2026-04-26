import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import fs from "fs";
import os from "os";
import path from "path";
import { buildContractYaml, type ContractDraftInput } from "@/lib/contract-draft";
import {
  createAppContractViaControlPlane,
  validateContractViaControlPlane,
} from "@/lib/control-plane-client";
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

  try {
    const controlPlaneAppContract = await createAppContractViaControlPlane({
      ...body,
      write: false,
    });

    if (controlPlaneAppContract) {
      const validation = controlPlaneAppContract.validation;
      return NextResponse.json({
        valid: Boolean(validation?.valid && controlPlaneAppContract.success),
        errors: validation?.errors ?? (controlPlaneAppContract.error ? [controlPlaneAppContract.error] : []),
        warnings: [
          ...(validation?.warnings ?? []),
          ...(controlPlaneAppContract.warnings ?? []),
        ],
        output: validation?.output ?? "",
        yaml: controlPlaneAppContract.yaml ?? "",
        validationSource: "control-plane-app-contract",
      });
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "control-plane app contract creation failed";

    const legacy = validateDraftLocally(body);
    return NextResponse.json({
      ...legacy,
      warnings: [`Control-plane unavailable, used legacy contract builder: ${message}`],
      validationSource: "legacy-fallback",
    });
  }

  const legacyYaml = buildContractYaml(body);

  try {
    const controlPlaneValidation = await validateContractViaControlPlane({
      kind: "app",
      yaml: legacyYaml,
    });

    if (controlPlaneValidation) {
      return NextResponse.json({
        ...controlPlaneValidation,
        yaml: legacyYaml,
        validationSource: "control-plane-validation",
      });
    }
  } catch {
    // Fall through to local legacy validation.
  }

  return NextResponse.json({
    ...validateDraftLocally(body, legacyYaml),
    validationSource: "legacy",
  });
}

function validateDraftLocally(body: ContractDraftInput, yaml = buildContractYaml(body)) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-contract-"));
  const tempFile = path.join(tempDir, `${body.name || "draft"}.app.yaml`);

  try {
    fs.writeFileSync(tempFile, yaml, "utf-8");
    return {
      ...validateAppContractFile(tempFile),
      yaml,
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
