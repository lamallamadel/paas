import { NextResponse } from "next/server";
import { spawnSync } from "child_process";
import { repoRoot, kubeconfigPath } from "@/lib/runtime-config";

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

function kubectlJson<T>(args: string[]): T {
  const full = kubeconfigPath ? ["--kubeconfig", kubeconfigPath, ...args] : args;

  const result = spawnSync("kubectl", full, {
    cwd: repoRoot,
    encoding: "utf-8",
    timeout: 10000,
  });

  if ((result.status ?? 1) !== 0) {
    throw new Error(result.stderr || result.stdout || "kubectl failed");
  }

  return JSON.parse(result.stdout) as T;
}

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

export async function GET() {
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
