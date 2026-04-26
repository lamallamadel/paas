import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import fs from "fs";
import path from "path";
import * as yaml from "js-yaml";
import { getProjectContractPath } from "@/lib/contracts";
import { createApp, buildApp, deployApp } from "@/lib/paas-cli";
import { readOnlyErrorResponse } from "@/lib/read-only";
import {
  addProjectAppRefViaControlPlane,
  buildAppViaControlPlane,
  createAppContractViaControlPlane,
  deployAppViaControlPlane,
} from "@/lib/control-plane-client";
import { isReadOnlyMode, repoRoot } from "@/lib/runtime-config";
import {
  auditAction,
  canPerformAction,
  checkRateLimit,
  forbiddenActionResponse,
  getRequesterId,
} from "@/lib/action-guard";

export const dynamic = "force-dynamic";

function resolveProjectNamespace(
  contract: Record<string, unknown>,
  projectName: string
): string {
  const namespace = contract.namespace;
  if (
    namespace &&
    typeof namespace === "object" &&
    "name" in namespace &&
    typeof namespace.name === "string" &&
    namespace.name
  ) {
    return namespace.name;
  }

  return contract.scope === "platform"
    ? `platform-${projectName}`
    : `project-${projectName}`;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name: projectName } = await params;
  const requesterId = getRequesterId(request.headers);
  const identity = await requireIdentity(request);

  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canPerformAction("create", identity.roles)) {
    auditAction({
      action: "project:create-app",
      appName: `${projectName}/<new-app>`,
      requesterId,
      outcome: "forbidden",
    });
    return NextResponse.json(forbiddenActionResponse("create", identity.roles), {
      status: 403,
    });
  }

  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
  }

  if (!checkRateLimit("create", requesterId)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();
  const {
    name: appName,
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

  if (!appName || typeof appName !== "string") {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }

  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(appName)) {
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

  // Find the project contract file
  const relPath = getProjectContractPath(projectName);
  if (!relPath) {
    return NextResponse.json(
      { error: `Project "${projectName}" not found` },
      { status: 404 }
    );
  }

  const absPath = path.join(repoRoot, relPath);
  let raw: string;
  try {
    raw = fs.readFileSync(absPath, "utf-8");
  } catch {
    return NextResponse.json(
      { error: "Failed to read project contract" },
      { status: 500 }
    );
  }

  let contract: Record<string, unknown>;
  try {
    contract = yaml.load(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Failed to parse project contract" },
      { status: 500 }
    );
  }

  // Check for duplicate app name in project
  const apps = (contract.apps as Array<Record<string, unknown>>) || [];
  if (apps.some((a) => a.name === appName || (a.ref && String(a.ref).includes(`${appName}.app.yaml`)))) {
    return NextResponse.json(
      { error: `App "${appName}" already exists in project "${projectName}"` },
      { status: 409 }
    );
  }

  // Step 1: Create the standalone .app.yaml via paas.sh create
  const createArgs = [appName];
  const projectNamespace = resolveProjectNamespace(contract, projectName);
  createArgs.push("--namespace", projectNamespace);

  if (profile && profile !== "default") createArgs.push("--profile", profile);
  if (sourceType && sourceType !== "image") createArgs.push("--source", sourceType);
  if (sourceType === "git") {
    if (repo) createArgs.push("--repo", repo);
    if (ref) createArgs.push("--ref", ref);
    if (dockerfile) createArgs.push("--dockerfile", dockerfile);
    if (context) createArgs.push("--context", context);
    if (registry) createArgs.push("--registry", registry);
  } else {
    if (image) createArgs.push("--image", image);
  }
  if (port) createArgs.push("--port", String(port));
  if (host) createArgs.push("--host", host);
  if (replicas) createArgs.push("--replicas", String(replicas));
  if (cpuRequest) createArgs.push("--cpu-request", String(cpuRequest));
  if (cpuLimit) createArgs.push("--cpu-limit", String(cpuLimit));
  if (memoryRequest) createArgs.push("--memory-request", String(memoryRequest));
  if (memoryLimit) createArgs.push("--memory-limit", String(memoryLimit));

  let createResult: { contractPath?: string; source: "control-plane" | "legacy" };
  try {
    const controlPlaneResult = await createAppContractViaControlPlane({
      name: appName,
      namespace: projectNamespace,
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
      createResult = {
        ...createApp(createArgs),
        source: "legacy",
      };
    }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Failed to create app contract";
    auditAction({
      action: "project:create-app",
      appName: `${projectName}/${appName}`,
      requesterId,
      outcome: "error",
      detail: errorMessage,
    });
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }

  // Step 2: Add ref to the project's .project.yaml.
  // Prefer the control-plane boundary; keep legacy local write as fallback while migrating.
  let projectUpdateSource: "control-plane" | "legacy" = "legacy";
  const legacyUpdateProjectContract = () => {
    apps.push({ ref: createResult.contractPath });
    contract.apps = apps;

    const newYaml = yaml.dump(contract, {
      lineWidth: -1,
      noRefs: true,
      quotingType: '"',
    });
    fs.writeFileSync(absPath, newYaml, "utf-8");
  };

  try {
    const controlPlaneProjectUpdate = await addProjectAppRefViaControlPlane(projectName, {
      projectPath: relPath,
      appRef: createResult.contractPath,
      write: true,
    });

    if (controlPlaneProjectUpdate) {
      if (!controlPlaneProjectUpdate.success) {
        const detail =
          controlPlaneProjectUpdate.error ||
          controlPlaneProjectUpdate.validation?.errors?.join("; ") ||
          "Control-plane failed to update project contract";
        throw new Error(detail);
      }
      projectUpdateSource = "control-plane";
    } else {
      legacyUpdateProjectContract();
    }
  } catch (error) {
    try {
      legacyUpdateProjectContract();
    } catch {
      const errorMessage =
        error instanceof Error ? error.message : "control-plane project update failed";
      return NextResponse.json(
        {
          error: "App contract created but failed to update project contract",
          detail: errorMessage,
        },
        { status: 500 }
      );
    }
  }

  let deployed = false;
  let deployWarning: string | undefined;
  let output = "";
  if (deploy) {
    if (!canPerformAction("deploy", identity.roles)) {
      deployWarning = "App created but insufficient permissions to deploy";
    }

    // Build first for git-source apps (image is a placeholder until build runs)
    if (!deployWarning && sourceType === "git") {
      try {
        const controlPlaneBuild = await buildAppViaControlPlane(appName).catch(() => null);
        const buildResult = controlPlaneBuild ?? buildApp(appName);
        output += buildResult.output || "";
        if (!buildResult.success) {
          deployWarning = "App created but build failed: " + (buildResult.output || "unknown error");
        }
      } catch (error) {
        deployWarning =
          error instanceof Error ? error.message : "App created but build failed";
      }
    }

    if (!deployWarning) {
      try {
        const controlPlaneDeploy = await deployAppViaControlPlane(appName).catch(() => null);
        const deployResult = controlPlaneDeploy ?? deployApp(appName);
        deployed = deployResult.success;
        if (deployResult.output) output += (output ? "\n" : "") + deployResult.output;
        if (!deployResult.success) {
          deployWarning = "App created but deploy returned errors";
        }
      } catch (error) {
        deployWarning =
          error instanceof Error ? error.message : "App created but deploy failed";
      }
    }
  }

  auditAction({
    action: "project:create-app",
    appName: `${projectName}/${appName}`,
    requesterId,
    outcome: deployed || !deploy ? "success" : "error",
    detail: `created=true deployed=${deployed}`,
  });

  return NextResponse.json({
    success: deployed || !deploy,
    name: appName,
    project: projectName,
    created: true,
    deployed,
    contractPath: createResult.contractPath,
    createSource: createResult.source,
    projectUpdateSource,
    ...(output ? { output } : {}),
    ...(deployWarning ? { warning: deployWarning } : {}),
  });
}
