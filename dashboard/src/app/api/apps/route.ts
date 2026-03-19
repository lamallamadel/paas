import { NextResponse } from "next/server";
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

export const dynamic = "force-dynamic";

const REPO_ROOT = repoRoot;
const PAAS_SCRIPT = paasScriptPath;
const DEFAULT_KUBECONFIG = kubeconfigPath;

export async function GET() {
  return NextResponse.json(listApps());
}

export async function POST(request: Request) {
  if (isReadOnlyMode) {
    return NextResponse.json(readOnlyErrorResponse(), { status: 409 });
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
    return NextResponse.json(
      { error: "name is required" },
      { status: 400 }
    );
  }

  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
    return NextResponse.json(
      { error: "Invalid app name: lowercase letters, digits, dashes only" },
      { status: 400 }
    );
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
    return NextResponse.json(
      {
        error: result.stderr?.trim() || result.stdout?.trim() || "Failed to create app",
      },
      { status: 500 }
    );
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
    const deployResult = spawnSync(
      "bash",
      deployArgs,
      {
        cwd: REPO_ROOT,
        encoding: "utf-8",
        timeout: 30000,
        env: {
          ...process.env,
          PATH: `${process.env.HOME}/bin:${process.env.PATH}`,
        },
      }
    );

    if ((deployResult.status ?? 1) !== 0) {
      const warning =
        deployResult.stderr?.trim() ||
        deployResult.stdout?.trim() ||
        "App created but deploy failed";
      return NextResponse.json({
        success: true,
        name,
        created: true,
        deployed: false,
        message: result.stdout.trim(),
        warning,
      });
    }

    return NextResponse.json({
      success: true,
      name,
      created: true,
      deployed: true,
      message: result.stdout.trim(),
      deployOutput: deployResult.stdout.trim(),
    });
  }

  return NextResponse.json({
    success: true,
    created: true,
    deployed: false,
    message: result.stdout.trim(),
    name,
  });
}
