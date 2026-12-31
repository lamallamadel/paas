import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { controlPlaneRefusal } from "@/lib/control-plane-error";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { type ContractDraftInput } from "@/lib/contract-draft";
import {
  createAppContractViaControlPlane,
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

  // Strict path: dashboard does not build or validate contracts locally.
  // The control-plane is the only contract builder/validator.
  try {
    const controlPlaneAppContract = await createAppContractViaControlPlane({
      ...body,
      write: false,
    });

    if (!controlPlaneAppContract) {
      return NextResponse.json(
        {
          error: "No control-plane configured. Set CONTROL_PLANE_URL to enable contract validation.",
        },
        { status: 503 }
      );
    }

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
  } catch (error) {
    const refused = controlPlaneRefusal(error);
    if (refused) return refused;
    const message =
      error instanceof Error ? error.message : "control-plane app contract creation failed";

    return NextResponse.json(
      {
        error: "Control-plane unavailable — contract validation is not possible.",
        detail: message,
      },
      { status: 503 }
    );
  }
}
