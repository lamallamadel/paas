import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { kubectlJson } from "@/lib/kubectl";
import { invalidAppNameResponse } from "@/lib/validate-name";
import { getContractPath } from "@/lib/contracts";
import { repoRoot } from "@/lib/runtime-config";
import yaml from "js-yaml";
import fs from "fs";
import path from "path";
import { getAppBuildStatusViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

function isPlaceholderImage(value: unknown): boolean {
  return typeof value === "string" && value.includes("<will-be-set-by-build>");
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("doctor", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("doctor", identity.roles), { status: 403 });
  }

  const controlPlaneResult = await getAppBuildStatusViaControlPlane(name).catch(() => null);
  if (controlPlaneResult) {
    return NextResponse.json(controlPlaneResult);
  }

  const contractRel = getContractPath(name);
  if (!contractRel) {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }

  const contractAbs = path.resolve(repoRoot, contractRel);
  let doc: Record<string, unknown>;
  try {
    doc = yaml.load(fs.readFileSync(contractAbs, "utf-8")) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Failed to read contract" }, { status: 500 });
  }

  const source = (doc.source as Record<string, string> | undefined) || {};
  const image = doc.image;
  const imagePlaceholder = isPlaceholderImage(image);
  const imageConfigured =
    typeof image === "string" && image.trim().length > 0 && !imagePlaceholder;

  if (!source.type || source.type === "image") {
    return NextResponse.json({
      buildRequired: false,
      status: "not_applicable",
      sourceType: "image",
      imageConfigured,
      imagePlaceholder,
      deployable: imageConfigured,
      repoConfigured: false,
      reason: imageConfigured
        ? "Image source configured"
        : imagePlaceholder
          ? "Placeholder image unresolved"
          : "Image not configured",
      warnings: imageConfigured
        ? []
        : ["No deployable image is configured for this app yet."],
    });
  }

  if (source.type === "local") {
    return NextResponse.json({
      buildRequired: false,
      status: "not_supported",
      sourceType: "local",
      imageConfigured,
      imagePlaceholder,
      deployable: imageConfigured,
      repoConfigured: false,
      reason: "Local source requires an external delivery step",
      warnings: ["Local source is declared but no dashboard build workflow is available."],
    });
  }

  const repoConfigured = Boolean(source.repo && source.repo.trim().length > 0);
  const namespace = doc.namespace as string;

  try {
    const data = kubectlJson<{
      items?: Array<{
        metadata?: { name?: string; creationTimestamp?: string };
        status?: {
          active?: number;
          conditions?: Array<{ type: string; status: string }>;
        };
      }>;
    }>([
      "-n",
      namespace,
      "get",
      "jobs",
      "-l",
      `app.kubernetes.io/name=${name},purpose=build`,
      "-o",
      "json",
    ]);

    const items = (data.items || []).slice().sort((a, b) =>
      String(a.metadata?.creationTimestamp || "").localeCompare(
        String(b.metadata?.creationTimestamp || "")
      )
    );

    if (items.length === 0) {
      return NextResponse.json({
        buildRequired: true,
        status: "not_started",
        sourceType: "git",
        imageConfigured,
        imagePlaceholder,
        deployable: false,
        repoConfigured,
        reason: repoConfigured ? "No build has been triggered yet" : "Repository not configured",
        warnings: repoConfigured
          ? ["Git source is configured, but no build job has been executed yet."]
          : ["Git source is selected, but repository information is incomplete."],
      });
    }

    const latest = items[items.length - 1];
    const conditions = latest.status?.conditions || [];
    const complete = conditions.find((c) => c.type === "Complete");
    const failed = conditions.find((c) => c.type === "Failed");

    let status = "pending";
    if (complete?.status === "True") status = "succeeded";
    else if (failed?.status === "True") status = "failed";
    else if ((latest.status?.active || 0) > 0) status = "running";

    return NextResponse.json({
      buildRequired: true,
      status,
      jobName: latest.metadata?.name,
      sourceType: "git",
      imageConfigured,
      imagePlaceholder,
      deployable: status === "succeeded",
      repoConfigured,
      reason:
        status === "succeeded"
          ? "Latest build completed"
          : status === "running"
            ? "Build job is running"
            : status === "failed"
              ? "Latest build failed"
              : "Build job exists but is not complete",
      warnings: [],
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to query build jobs";

    return NextResponse.json({
      buildRequired: true,
      status: "unknown",
      sourceType: "git",
      imageConfigured,
      imagePlaceholder,
      deployable: false,
      repoConfigured,
      reason: message,
      warnings: [message],
    });
  }
}
