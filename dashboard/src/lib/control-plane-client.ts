export type ControlPlaneContractKind = "app" | "project";

export type ControlPlaneValidationResult = {
  valid: boolean;
  kind?: string;
  path?: string;
  errors: string[];
  warnings: string[];
  output?: string;
  normalizedYaml?: string | null;
};

type ValidateContractInput = {
  kind: ControlPlaneContractKind;
  yaml: string;
};

function controlPlaneBaseUrl(): string | null {
  const raw = process.env.CONTROL_PLANE_URL || process.env.PAAS_CONTROL_PLANE_URL || "";
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.replace(/\/+$/, "") : null;
}

function timeoutMs(): number {
  const raw = Number(process.env.CONTROL_PLANE_TIMEOUT_MS || "3000");
  return Number.isFinite(raw) && raw > 0 ? raw : 3000;
}

export async function validateContractViaControlPlane(
  input: ValidateContractInput
): Promise<ControlPlaneValidationResult | null> {
  const baseUrl = controlPlaneBaseUrl();
  if (!baseUrl) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs());

  try {
    const response = await fetch(`${baseUrl}/v1/contracts/validate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(
        `control-plane validation failed with HTTP ${response.status}${body ? `: ${body}` : ""}`
      );
    }

    const payload = (await response.json()) as ControlPlaneValidationResult;
    return {
      valid: Boolean(payload.valid),
      kind: payload.kind,
      path: payload.path,
      errors: Array.isArray(payload.errors) ? payload.errors : [],
      warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
      output: typeof payload.output === "string" ? payload.output : "",
      normalizedYaml:
        typeof payload.normalizedYaml === "string" ? payload.normalizedYaml : null,
    };
  } finally {
    clearTimeout(timeout);
  }
}
