import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { readOnlyErrorResponse } from "@/lib/read-only";
import { buildAppViaControlPlane, createAppContractViaControlPlane, deployAppViaControlPlane, listAppsViaControlPlane } from "@/lib/control-plane-client";
import { isReadOnlyMode } from "@/lib/runtime-config";
import {
  auditAction,
  canPerformAction,
  checkRateLimit,
  forbiddenActionResponse,
  getRequesterId,
} from "@/lib/action-guard";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const controlPlaneApps = await listAppsViaControlPlane();
    if (!controlPlaneApps) {
      return NextResponse.json(
        { error: "Control-plane unavailable for app list", source: "control-plane" },
        { status: 503 }
      );
    }
    return NextResponse.json(controlPlaneApps);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to list applications";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const requesterId = getRequesterId(request.headers);
  const identity = await requireIdentity(request);

  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("create", identity.roles)) {
    auditAction({
      action: "create",
      appName: "<new-app>",
      requesterId,
      outcome: "forbidden",
      detail: JSON.stringify(forbiddenActionResponse("create", identity.roles)),
    });
    return NextResponse.json(forbiddenActionResponse("create", identity.roles), {
      status: 403,
    });
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("create", requesterId)) {
    auditAction({
      action: "create",
      appName: "<new-app>",
      requesterId,
      outcome: "rate_limited",
    });
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();
  const {
    name,
    profile,
    sourceType,
    image,
    repo,
    ref,
    dockerfile,
    context,
    registry,
    port,
    host,
    replicas,
    cpuRequest,
    cpuLimit,
    memoryRequest,
    memoryLimit,
    deploy,
  } = body;

  if (!name || typeof name !== "string") {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }

  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
    return NextResponse.json(
      { error: "Invalid app name: lowercase letters, digits, dashes only" },
      { status: 400 }
    );
  }

  if (sourceType === "local") {
    return NextResponse.json(
      { error: "Local source is not yet supported in the dashboard create flow" },
      { status: 400 }
    );
  }

  if ((!sourceType || sourceType === "image") && (!image || !String(image).trim())) {
    return NextResponse.json(
      { error: "Image source requires a valid image before creation" },
      { status: 400 }
    );
  }

  if (sourceType === "git" && (!repo || !String(repo).trim() || !registry || !String(registry).trim())) {
    return NextResponse.json(
      { error: "Git source requires both repository and registry before creation" },
      { status: 400 }
    );
  }

  if (sourceType === "git" && !deploy) {
    return NextResponse.json(
      { error: "Git-source apps must be created with deploy so the first build resolves the image placeholder" },
      { status: 400 }
    );
  }

  if (deploy) {
    if (!canPerformAction("deploy", identity.roles)) {
      auditAction({
        action: "deploy",
        appName: name,
        requesterId,
        outcome: "forbidden",
        detail: JSON.stringify(forbiddenActionResponse("deploy", identity.roles)),
      });
      return NextResponse.json(forbiddenActionResponse("deploy", identity.roles), {
        status: 403,
      });
    }
  }

  const existing = await listAppsViaControlPlane();
  if (!existing) {
    return NextResponse.json(
      { error: "Control-plane unavailable for app duplicate check", source: "control-plane" },
      { status: 503 }
    );
  }
  if (existing.some((app) => app.name === name)) {
    return NextResponse.json(
      { error: `App "${name}" already exists` },
      { status: 409 }
    );
  }
  let createResult: { contractPath?: string; source: "control-plane" | "legacy" };
  try {
    const controlPlaneResult = await createAppContractViaControlPlane({
      name,
      profile,
      sourceType: sourceType || "image",
      image,
      repo,
      ref,
      dockerfile,
      context,
      registry,
      port,
      host,
      replicas,
      cpuRequest,
      cpuLimit,
      memoryRequest,
      memoryLimit,
      write: true,
    });

    if (controlPlaneResult) {
      if (!controlPlaneResult.success || !controlPlaneResult.contractPath) {
        const detail =
          controlPlaneResult.error ||
          controlPlaneResult.validation?.errors?.join("; ") ||
          "Control-plane failed to create app contract";
        throw new Error(detail);
      }

      createResult = {
        contractPath: controlPlaneResult.contractPath,
        source: "control-plane",
      };
    } else {
      const message = "Control-plane unavailable for app contract creation";
      auditAction({
        action: "create",
        appName: name,
        requesterId,
        outcome: "error",
        detail: message,
      });
      return NextResponse.json({ error: message, source: "control-plane" }, { status: 503 });
    }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Failed to create app";
    auditAction({
      action: "create",
      appName: name,
      requesterId,
      outcome: "error",
      detail: errorMessage,
    });
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }

  if (deploy) {
    let deployed = false;
    let deployWarning: string | undefined;
    let output = "";

    // Build first for git-source apps (image is a placeholder until build runs)
    if (sourceType === "git") {
      try {
        const buildResult = await buildAppViaControlPlane(name);
        if (!buildResult) {
          deployWarning = "App created but control-plane unavailable for build";
        } else {
          output += buildResult.output || "";
          if (!buildResult.success) {
            deployWarning = "App created but build failed: " + (buildResult.output || "unknown error");
          }
        }
      } catch (error) {
        deployWarning =
          error instanceof Error ? error.message : "App created but build failed";
      }
    }

    if (!deployWarning) {
      try {
        const deployResult = await deployAppViaControlPlane(name);
        if (!deployResult) {
          deployWarning = "App created but control-plane unavailable for deploy";
        } else {
          deployed = deployResult.success;
          if (deployResult.output) output += (output ? "\n" : "") + deployResult.output;
          if (!deployResult.success) {
            deployWarning = "App created but deploy returned errors";
          }
        }
      } catch (error) {
        deployWarning =
          error instanceof Error ? error.message : "App created but deploy failed";
      }
    }

    auditAction({
      action: "create",
      appName: name,
      requesterId,
      outcome: deployed ? "success" : "error",
      detail: `created=true deployed=${deployed}`,
    });

    return NextResponse.json({
      success: deployed,
      name,
      created: true,
      deployed,
      contractPath: createResult.contractPath,
      createSource: createResult.source,
      ...(output ? { output } : {}),
      ...(deployWarning ? { warning: deployWarning } : {}),
    });
  }

  auditAction({
    action: "create",
    appName: name,
    requesterId,
    outcome: "success",
    detail: "created=true deployed=false",
  });

  return NextResponse.json({
    success: true,
    created: true,
    deployed: false,
    contractPath: createResult.contractPath,
    createSource: createResult.source,
    name,
  });
}
