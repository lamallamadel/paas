import { NextResponse } from "next/server";
import { listContracts } from "@/lib/contracts";
import { execSync } from "child_process";
import path from "path";

export const dynamic = "force-dynamic";

const REPO_ROOT = path.resolve(process.cwd(), "..");
const PAAS_SCRIPT = path.join(REPO_ROOT, "infra/scripts/paas/paas.sh");

export async function GET() {
  const apps = listContracts();
  return NextResponse.json(apps);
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

  const existing = listContracts();
  if (existing.some((a) => a.name === name)) {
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

  try {
    const stdout = execSync(`bash "${PAAS_SCRIPT}" ${args.join(" ")}`, {
      cwd: REPO_ROOT,
      encoding: "utf-8",
      timeout: 10000,
      stdio: ["pipe", "pipe", "pipe"],
    });

    return NextResponse.json({
      success: true,
      message: stdout.trim(),
      name,
    });
  } catch (err: unknown) {
    const e = err as { stderr?: string };
    return NextResponse.json(
      { error: (e.stderr ?? "").toString().trim() || "Failed to create app" },
      { status: 500 }
    );
  }
}
