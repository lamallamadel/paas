import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { listApps } from "@/lib/paas-cli";
import { spawnSync } from "child_process";
import path from "path";
import { readOnlyErrorResponse } from "@/lib/read-only";
import {
  isReadOnlyMode,
  kubeconfigPath,
  paasScriptPath,
  repoRoot,
} from "@/lib/runtime-config";
import {
  auditAction,
  canPerformAction,
  checkRateLimit,
  forbiddenActionResponse,
  getRequesterId,
} from "@/lib/action-guard";
import { authEnabled } from "@/lib/auth-enabled";

export const dynamic = "force-dynamic";

const REPO_ROOT = repoRoot;
const PAAS_SCRIPT = paasScriptPath;
const DEFAULT_KUBECONFIG = kubeconfigPath;

export async function GET() {
  return NextResponse.json(listApps());
}

export async function POST(request: NextRequest) {
  const requesterId = getRequesterId(request.headers);

  if (authEnabled) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canPerformAction("create", token.roles)) {
      auditAction({
        action: "create",
        appName: "<new-app>",
        requesterId,
        outcome: "forbidden",
        detail: JSON.stringify(forbiddenActionResponse("create", token.roles)),
      });
      return NextResponse.json(forbiddenActionResponse("create", token.roles), {
        status: 403,
      });
    }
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
    image,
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

  if (authEnabled && deploy) {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canPerformAction("deploy", token.roles)) {
      auditAction({
        action: "deploy",
        appName: name,
        requesterId,
        outcome: "forbidden",
        detail: JSON.stringify(forbiddenActionResponse("deploy", token.roles)),
      });
      return NextResponse.json(forbiddenActionResponse("deploy", token.roles), {
        status: 403,
      });
    }
  }

  const existing = listApps();
  if (existing.some((app) => app.name === name)) {
    return NextResponse.json(
      { error: `App "${name}" already exists` },
      { status: 409 }
    );
  }

  const args = ["create", name];
  if (profile && profile !== "default") args.push("--profile", profile);
  if (image) args.push("--image", image);
  if (port) args.push("--port", String(port));
  if (host) args.push("--host", host);
  if (replicas) args.push("--replicas", String(replicas));
  if (cpuRequest) args.push("--cpu-request", String(cpuRequest));
  if (cpuLimit) args.push("--cpu-limit", String(cpuLimit));
  if (memoryRequest) args.push("--memory-request", String(memoryRequest));
  if (memoryLimit) args.push("--memory-limit", String(memoryLimit));

  const result = spawnSync("bash", [PAAS_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf-8",
    timeout: 10000,
    env: {
      ...process.env,
      PATH: `${process.env.HOME}/bin:${process.env.PATH}`,
    },
  });

  if ((result.status ?? 1) !== 0) {
    const errorMessage =
      result.stderr?.trim() || result.stdout?.trim() || "Failed to create app";
    auditAction({
      action: "create",
      appName: name,
      requesterId,
      outcome: "error",
      detail: errorMessage,
    });
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }

  const contractPath = path.join(
    REPO_ROOT,
    "infra/platform-contract/examples",
    `${name}.app.yaml`
  );

  if (deploy) {
    const deployArgs = [PAAS_SCRIPT, "deploy", contractPath];
    if (DEFAULT_KUBECONFIG) {
      deployArgs.push(DEFAULT_KUBECONFIG);
    }

    const deployResult = spawnSync("bash", deployArgs, {
      cwd: REPO_ROOT,
      encoding: "utf-8",
      timeout: 30000,
      env: {
        ...process.env,
        PATH: `${process.env.HOME}/bin:${process.env.PATH}`,
      },
    });

    if ((deployResult.status ?? 1) !== 0) {
      const warning =
        deployResult.stderr?.trim() ||
        deployResult.stdout?.trim() ||
        "App created but deploy failed";

      auditAction({
        action: "create",
        appName: name,
        requesterId,
        outcome: "error",
        detail: `created=true deployed=false warning=${warning}`,
      });

      return NextResponse.json({
        success: true,
        name,
        created: true,
        deployed: false,
        message: result.stdout.trim(),
        warning,
      });
    }

    auditAction({
      action: "create",
      appName: name,
      requesterId,
      outcome: "success",
      detail: "created=true deployed=true",
    });

    return NextResponse.json({
      success: true,
      name,
      created: true,
      deployed: true,
      message: result.stdout.trim(),
      deployOutput: deployResult.stdout.trim(),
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
    message: result.stdout.trim(),
    name,
  });
}
