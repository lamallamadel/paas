import { NextResponse } from "next/server";
import { getContract } from "@/lib/contracts";
import { validateContract, renderContract } from "@/lib/paas-cli";
import { execSync } from "child_process";
import path from "path";

export const dynamic = "force-dynamic";

const REPO_ROOT = path.resolve(process.cwd(), "..");

interface DoctorStep {
  name: string;
  status: "ok" | "warn" | "error";
  message: string;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const app = getContract(name);
  if (!app) {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }

  const steps: DoctorStep[] = [];

  // Step 1: Validate contract
  const validation = validateContract(app.contractPath);
  steps.push({
    name: "Contract validation",
    status: validation.valid ? "ok" : "error",
    message: validation.valid
      ? "Contract is valid"
      : validation.errors.join("; "),
  });

  // Step 2: Render bundle
  const render = renderContract(app.contractPath);
  steps.push({
    name: "Bundle render",
    status: render.files.length > 0 ? "ok" : "error",
    message:
      render.files.length > 0
        ? `${render.files.length} files rendered`
        : "Render failed",
  });

  // Step 3: Kustomize build
  if (render.outputDir && render.files.length > 0) {
    try {
      execSync(`kubectl kustomize "${render.outputDir}"`, {
        cwd: REPO_ROOT,
        encoding: "utf-8",
        timeout: 10000,
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env, PATH: `${process.env.HOME}/bin:${process.env.PATH}` },
      });
      steps.push({
        name: "Kustomize build",
        status: "ok",
        message: "Build succeeded",
      });
    } catch {
      steps.push({
        name: "Kustomize build",
        status: "error",
        message: "Kustomize build failed",
      });
    }
  }

  // Step 4: Cluster connectivity
  steps.push({
    name: "Cluster connectivity",
    status: "warn",
    message: "No kubeconfig available (offline mode)",
  });

  const overallStatus = steps.some((s) => s.status === "error")
    ? "error"
    : steps.some((s) => s.status === "warn")
    ? "warn"
    : "ok";

  return NextResponse.json({ name, steps, overallStatus });
}
