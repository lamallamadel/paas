import { NextResponse } from "next/server";
import { kubectlJson } from "@/lib/kubectl";
import { invalidAppNameResponse } from "@/lib/validate-name";
import { getContractPath } from "@/lib/contracts";
import { repoRoot } from "@/lib/runtime-config";
import yaml from "js-yaml";
import fs from "fs";
import path from "path";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const bad = invalidAppNameResponse(name);
  if (bad) return bad;

  const contractRel = getContractPath(name);
  if (!contractRel) {
    return NextResponse.json({ error: "App not found" }, { status: 404 });
  }

  const contractAbs = path.resolve(repoRoot, contractRel);
  let doc: Record<string, unknown>;
  try {
    doc = yaml.load(fs.readFileSync(contractAbs, "utf-8")) as Record<
      string,
      unknown
    >;
  } catch {
    return NextResponse.json(
      { error: "Failed to read contract" },
      { status: 500 }
    );
  }

  const source = (doc.source as Record<string, string>) || {};
  if (!source.type || source.type === "image") {
    return NextResponse.json({ buildRequired: false, status: "not_applicable" });
  }

  const namespace = doc.namespace as string;
  try {
    const data = kubectlJson<{
      items?: Array<{
        metadata?: { name?: string };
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
    const items = data.items || [];
    if (items.length === 0) {
      return NextResponse.json({ buildRequired: true, status: "no_builds" });
    }

    const latest = items[items.length - 1];
    const conditions = latest.status?.conditions || [];
    const complete = conditions.find(
      (c: { type: string }) => c.type === "Complete"
    );
    const failed = conditions.find(
      (c: { type: string }) => c.type === "Failed"
    );

    let status = "pending";
    if (complete?.status === "True") status = "succeeded";
    else if (failed?.status === "True") status = "failed";
    else if ((latest.status?.active || 0) > 0) status = "running";

    return NextResponse.json({
      buildRequired: true,
      status,
      jobName: latest.metadata?.name,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to query build jobs";

    return NextResponse.json({
      buildRequired: true,
      status: "unknown",
      error: message,
    });
  }
}
