import { NextResponse } from "next/server";
import { kubectlJson } from "@/lib/kubectl";

export const dynamic = "force-dynamic";

type KubeIngress = {
  metadata: {
    name: string;
    namespace: string;
  };
  spec?: {
    ingressClassName?: string;
    rules?: Array<{
      host?: string;
      http?: {
        paths?: Array<{
          path?: string;
          backend?: {
            service?: {
              name?: string;
              port?: {
                number?: number;
                name?: string;
              };
            };
          };
        }>;
      };
    }>;
  };
};

type KubeIngressList = {
  items?: KubeIngress[];
};

export async function GET() {
  try {
    const ingresses = kubectlJson<KubeIngressList>([
      "get",
      "ingress",
      "-A",
      "-o",
      "json",
    ]);

    const items = ingresses.items ?? [];

    const routes = items.flatMap((ing) =>
      (ing.spec?.rules ?? []).flatMap((rule) =>
        (rule.http?.paths ?? []).map((path) => ({
          namespace: ing.metadata.namespace,
          ingress: ing.metadata.name,
          className: ing.spec?.ingressClassName ?? null,
          host: rule.host ?? null,
          path: path.path ?? "/",
          service: path.backend?.service?.name ?? null,
          servicePort:
            path.backend?.service?.port?.number ??
            path.backend?.service?.port?.name ??
            null,
        }))
      )
    );

    const exposedHosts = Array.from(
      new Set(routes.map((route) => route.host).filter(Boolean))
    ).sort();

    return NextResponse.json({
      component: "edge",
      status: routes.length === 0 ? "warn" : "ok",
      ingressCount: items.length,
      exposedHostCount: exposedHosts.length,
      exposedHosts,
      routes,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "edge module failed",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }
}
