import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import fs from "fs";
import path from "path";
import * as yaml from "js-yaml";
import { getProjectContractPath } from "@/lib/contracts";
import { readOnlyErrorResponse } from "@/lib/read-only";
import { isReadOnlyMode, contractsDir, repoRoot } from "@/lib/runtime-config";
import {
  auditAction,
  canPerformAction,
  checkRateLimit,
  forbiddenActionResponse,
  getRequesterId,
} from "@/lib/action-guard";
import { authEnabled } from "@/lib/auth-enabled";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name: projectName } = await params;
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
        action: "project:create-app",
        appName: `${projectName}/<new-app>`,
        requesterId,
        outcome: "forbidden",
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
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const body = await request.json();
  const { name: appName, image, port, host, replicas, cpuRequest, cpuLimit, memoryRequest, memoryLimit, profile } = body;

  if (!appName || typeof appName !== "string") {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }

  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(appName)) {
    return NextResponse.json(
      { error: "Invalid app name: lowercase letters, digits, dashes only" },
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

  // Check for duplicate app name
  const apps = (contract.apps as Array<Record<string, unknown>>) || [];
  if (apps.some((a) => a.name === appName)) {
    return NextResponse.json(
      { error: `App "${appName}" already exists in project "${projectName}"` },
      { status: 409 }
    );
  }

  // Build the new app entry
  const effectivePort = port ? Number(port) : profile === "nginx" ? 80 : 8080;
  const effectiveHost = host || `${appName}.dev.local`;

  const appEntry: Record<string, unknown> = {
    name: appName,
    image: image || "nginx:1.27",
    port: effectivePort,
    healthPath: "/",
    replicas: replicas ? Number(replicas) : 1,
    resources: {
      requests: {
        cpu: cpuRequest || "100m",
        memory: memoryRequest || "128Mi",
      },
      limits: {
        cpu: cpuLimit || "500m",
        memory: memoryLimit || "512Mi",
      },
    },
    service: {
      port: effectivePort,
    },
    ingress: {
      host: effectiveHost,
      className: "traefik",
    },
  };

  apps.push(appEntry);
  contract.apps = apps;

  // Write back
  try {
    const newYaml = yaml.dump(contract, {
      lineWidth: -1,
      noRefs: true,
      quotingType: '"',
    });
    fs.writeFileSync(absPath, newYaml, "utf-8");
  } catch {
    return NextResponse.json(
      { error: "Failed to write project contract" },
      { status: 500 }
    );
  }

  auditAction({
    action: "project:create-app",
    appName: `${projectName}/${appName}`,
    requesterId,
    outcome: "success",
  });

  return NextResponse.json({
    success: true,
    name: appName,
    project: projectName,
    created: true,
  });
}
