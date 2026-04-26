import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import { getProjectContractPath } from "@/lib/contracts";
import { kubectlJson } from "@/lib/kubectl";
import { invalidAppNameResponse } from "@/lib/validate-name";
import { repoRoot } from "@/lib/runtime-config";
import { getProjectTopologyViaControlPlane } from "@/lib/control-plane-client";
import type { TopologyNode, TopologyEdge } from "@/lib/types";

export const dynamic = "force-dynamic";

interface ProjectContract {
  name: string;
  scope?: string;
  namespace?: { name?: string };
  services?: Record<
    string,
    { mode?: string; shared?: Record<string, unknown>; dedicated?: Record<string, unknown> }
  >;
  apps?: Array<
    | { name: string; ingress?: { host?: string }; port?: number; attachedServices?: { service: string }[]; dependsOn?: string[]; exposure?: string }
    | { ref: string }
  >;
}

type KubePodList = {
  items?: Array<{
    metadata: { name: string; labels?: Record<string, string> };
    status: { phase?: string };
  }>;
};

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
  if (!canPerformAction("get", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("get", identity.roles), { status: 403 });
  }

  const controlPlaneResult = await getProjectTopologyViaControlPlane(name).catch(() => null);
  if (controlPlaneResult) {
    return NextResponse.json(controlPlaneResult);
  }

  const contractRelPath = getProjectContractPath(name);
  if (!contractRelPath) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  let project: ProjectContract;
  try {
    const absPath = path.resolve(repoRoot, contractRelPath);
    const raw = fs.readFileSync(absPath, "utf-8");
    project = yaml.load(raw) as ProjectContract;
  } catch {
    return NextResponse.json({ error: "Failed to read project contract" }, { status: 500 });
  }

  const scope = project.scope || "project";
  const nsOverride = project.namespace?.name;
  const namespace = nsOverride || (scope === "platform" ? `platform-${name}` : `project-${name}`);

  // Get live pod status
  const podsByApp: Record<string, string> = {};
  try {
    const pods = kubectlJson<KubePodList>(["get", "pods", "-n", namespace, "-o", "json"]);
    for (const pod of pods.items ?? []) {
      const appLabel = pod.metadata.labels?.["app.kubernetes.io/name"] || "";
      const phase = pod.status?.phase || "Unknown";
      const current = podsByApp[appLabel];
      if (!current || phase === "Running") {
        podsByApp[appLabel] = phase;
      }
    }
  } catch {
    // cluster may not be reachable — build topology from contract alone
  }

  const phaseToStatus = (phase?: string): TopologyNode["status"] => {
    if (!phase) return "unknown";
    if (phase === "Running") return "running";
    if (phase === "Pending") return "pending";
    if (phase === "Failed" || phase === "CrashLoopBackOff") return "error";
    return "unknown";
  };

  const nodes: TopologyNode[] = [];
  const edges: TopologyEdge[] = [];

  // Service nodes
  const services = project.services ?? {};
  for (const [svcName, svcConfig] of Object.entries(services)) {
    const mode = svcConfig.mode ?? "none";
    if (mode === "none") continue;

    // For dedicated services, check pod status
    let status: TopologyNode["status"] = "unknown";
    if (mode === "dedicated") {
      const podPhase = podsByApp[svcName] || podsByApp[`${name}-${svcName}`];
      status = phaseToStatus(podPhase);
    } else {
      status = "running"; // shared services are external
    }

    nodes.push({
      id: svcName,
      type: "service",
      mode: mode as "shared" | "dedicated",
      status,
    });
  }

  // App nodes + edges
  const apps = project.apps ?? [];
  for (const appDef of apps) {
    if ("ref" in appDef) continue; // skip ref apps for now

    const app = appDef as Exclude<typeof appDef, { ref: string }>;
    const appId = app.name;
    const attached = (app.attachedServices ?? []).map((a) => a.service);
    const deps = app.dependsOn ?? [];
    const exposure = app.exposure ?? (app.ingress?.host ? "public" : "internal");

    const podPhase = podsByApp[appId];
    const status = phaseToStatus(podPhase);

    nodes.push({
      id: appId,
      type: "app",
      exposure: exposure as TopologyNode["exposure"],
      status,
      ingress: app.ingress?.host,
      port: app.port,
      attachedServices: attached.length > 0 ? attached : undefined,
      dependsOn: deps.length > 0 ? deps : undefined,
    });

    // Service attachment edges
    for (const svc of attached) {
      edges.push({ from: appId, to: svc, type: "attached-service" });
    }

    // Dependency edges
    for (const dep of deps) {
      edges.push({ from: appId, to: dep, type: "depends-on" });
    }
  }

  return NextResponse.json({
    project: name,
    namespace,
    nodes,
    edges,
  });
}
