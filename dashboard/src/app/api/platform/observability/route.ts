import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { kubectlJson } from "@/lib/kubectl";
import { getPlatformModuleViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

type KubePod = {
  metadata: {
    name: string;
    namespace: string;
    labels?: Record<string, string>;
  };
  spec: { nodeName?: string };
  status: { phase?: string };
};

type KubeService = {
  metadata: {
    name: string;
    namespace: string;
    labels?: Record<string, string>;
  };
  spec?: {
    clusterIP?: string;
    ports?: Array<{
      name?: string;
      port?: number;
      targetPort?: number | string;
      protocol?: string;
    }>;
  };
};

type KubeList<T> = {
  items?: T[];
};

function isObservabilityLabels(labels?: Record<string, string>): boolean {
  if (!labels) return false;
  const values = Object.values(labels).join(" ").toLowerCase();
  const keys = Object.keys(labels).join(" ").toLowerCase();
  const blob = `${keys} ${values}`;
  return ["grafana", "prometheus", "loki", "tempo", "observability", "monitoring"].some((term) =>
    blob.includes(term)
  );
}

function isObservabilityName(name: string): boolean {
  const n = name.toLowerCase();
  return ["grafana", "prometheus", "loki", "tempo", "observability", "monitoring"].some((term) =>
    n.includes(term)
  );
}

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("get", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("get", identity.roles), { status: 403 });
  }

  const controlPlaneResult = await getPlatformModuleViaControlPlane("observability").catch(() => null);
  if (controlPlaneResult) {
    return NextResponse.json(controlPlaneResult);
  }

  try {
    const pods = kubectlJson<KubeList<KubePod>>([
      "get",
      "pods",
      "-A",
      "-o",
      "json",
    ]);

    const services = kubectlJson<KubeList<KubeService>>([
      "get",
      "svc",
      "-A",
      "-o",
      "json",
    ]);

    const podItems = (pods.items ?? []).filter(
      (p) => isObservabilityName(p.metadata.name) || isObservabilityLabels(p.metadata.labels)
    );

    const serviceItems = (services.items ?? []).filter(
      (s) => isObservabilityName(s.metadata.name) || isObservabilityLabels(s.metadata.labels)
    );

    const namespaces = Array.from(
      new Set([
        ...podItems.map((p) => p.metadata.namespace),
        ...serviceItems.map((s) => s.metadata.namespace),
      ])
    ).sort();

    const status =
      podItems.length === 0 && serviceItems.length === 0
        ? "warn"
        : podItems.some((p) => p.status.phase !== "Running")
        ? "warn"
        : "ok";

    return NextResponse.json({
      component: "observability",
      status,
      namespaces,
      pods: podItems.map((p) => ({
        name: p.metadata.name,
        namespace: p.metadata.namespace,
        phase: p.status.phase ?? "Unknown",
        node: p.spec.nodeName ?? null,
      })),
      services: serviceItems.map((s) => ({
        name: s.metadata.name,
        namespace: s.metadata.namespace,
        clusterIP: s.spec?.clusterIP ?? null,
        ports: s.spec?.ports ?? [],
      })),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "observability module failed",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }
}
