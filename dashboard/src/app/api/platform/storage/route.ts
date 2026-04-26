import { NextResponse, type NextRequest } from "next/server";
import { requireIdentity } from "@/lib/require-identity";
import { canPerformAction, forbiddenActionResponse } from "@/lib/action-guard";
import { kubectlJson } from "@/lib/kubectl";
import { getPlatformModuleViaControlPlane } from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

type KubePod = {
  metadata: { name: string };
  spec: { nodeName?: string };
  status: { phase?: string };
};

type KubeService = {
  metadata: { name: string };
  spec: {
    clusterIP?: string;
    ports?: Array<{
      name?: string;
      port?: number;
      targetPort?: number | string;
      protocol?: string;
    }>;
  };
};

type KubePvc = {
  metadata: { name: string };
  status: { phase?: string };
  spec: {
    resources: {
      requests: {
        storage?: string;
      };
    };
  };
};

type KubeList<T> = {
  items?: T[];
};

export async function GET(request: NextRequest) {
  const identity = await requireIdentity(request);
  if (!identity.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canPerformAction("get", identity.roles)) {
    return NextResponse.json(forbiddenActionResponse("get", identity.roles), { status: 403 });
  }

  const controlPlaneResult = await getPlatformModuleViaControlPlane("storage").catch(() => null);
  if (controlPlaneResult) {
    return NextResponse.json(controlPlaneResult);
  }

  try {
    const pods = kubectlJson<KubeList<KubePod>>([
      "get",
      "pods",
      "-n",
      "platform-shared",
      "-l",
      "app.kubernetes.io/name=object-storage",
      "-o",
      "json",
    ]);

    const svc = kubectlJson<KubeService>([
      "get",
      "svc",
      "object-storage",
      "-n",
      "platform-shared",
      "-o",
      "json",
    ]);

    const pvc = kubectlJson<KubeList<KubePvc>>([
      "get",
      "pvc",
      "-n",
      "platform-shared",
      "-l",
      "app.kubernetes.io/name=object-storage",
      "-o",
      "json",
    ]);

    const items = pods.items ?? [];

    const status =
      items.length === 0
        ? "error"
        : items.some((p) => p.status.phase !== "Running")
        ? "warn"
        : "ok";

    return NextResponse.json({
      component: "object-storage",
      status,
      pods: items.map((p) => ({
        name: p.metadata.name,
        phase: p.status.phase ?? "Unknown",
        node: p.spec.nodeName ?? null,
      })),
      service: {
        name: svc.metadata.name,
        clusterIP: svc.spec.clusterIP ?? null,
        ports: svc.spec.ports ?? [],
      },
      pvc: (pvc.items ?? []).map((v) => ({
        name: v.metadata.name,
        status: v.status.phase ?? "Unknown",
        storage: v.spec.resources.requests.storage ?? null,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "storage module failed",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }
}
