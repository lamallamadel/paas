import { NextResponse } from "next/server";
import { listApps } from "@/lib/paas-cli";
import { spawnSync } from "child_process";
import path from "path";

export const dynamic = "force-dynamic";

const REPO_ROOT = path.resolve(process.cwd(), "..");
const PAAS_SCRIPT = path.join(REPO_ROOT, "infra/scripts/paas/paas.sh");

export async function GET() {
  return NextResponse.json(listApps());
}

export async function POST(request: Request) {
  const body = await request.json();
  const { name, profile, image, port, host } = body;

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

  return NextResponse.json({
    success: true,
    message: result.stdout.trim(),
    name,
  });
}
