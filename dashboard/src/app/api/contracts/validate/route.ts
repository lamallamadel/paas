import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { buildContractYaml, type ContractDraftInput } from "@/lib/contract-draft";
import {
  createAppContractViaControlPlane,
  validateContractViaControlPlane,
} from "@/lib/control-plane-client";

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

  // Primary path: ask the control-plane to build and validate the contract.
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

    // Fallback: build YAML locally and ask control-plane to validate it.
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
          warnings: [
            ...(controlPlaneValidation.warnings ?? []),
            `Used local contract builder (control-plane app-contract unavailable): ${message}`,
          ],
          validationSource: "control-plane-validation",
        });
      }
    } catch {
      // Both control-plane paths failed — surface a clear error.
    }

    return NextResponse.json(
      {
        error: "Control-plane unavailable — contract validation is not possible.",
        detail: message,
      },
      { status: 503 }
    );
  }

  // createAppContractViaControlPlane returned null (no CONTROL_PLANE_URL configured).
  return NextResponse.json(
    {
      error: "No control-plane configured. Set CONTROL_PLANE_URL to enable contract validation.",
    },
    { status: 503 }
  );
}
