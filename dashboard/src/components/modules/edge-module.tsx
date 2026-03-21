"use client";

import { useEffect, useState } from "react";
import { FederatedModuleCard } from "./_shared/federated-module-card";

type EdgePayload = {
  status?: "ok" | "warn" | "error";
  ingressCount?: number;
  exposedHostCount?: number;
  exposedHosts?: string[];
  routes?: Array<{
    namespace: string;
    ingress: string;
    className: string | null;
    host: string | null;
    path: string;
    service: string | null;
    servicePort: number | string | null;
  }>;
  error?: string;
  detail?: string;
};

export function EdgeModule() {
  const [data, setData] = useState<EdgePayload | null>(null);

  useEffect(() => {
    fetch("/api/platform/edge")
      .then((r) => r.json() as Promise<EdgePayload>)
      .then(setData)
      .catch(() => setData({ error: "failed" }));
  }, []);

  if (!data) {
    return <div className="rounded-xl border p-5">Edge loading...</div>;
  }

  if (data.error) {
    return <div className="rounded-xl border p-5 text-red-500">Edge error</div>;
  }

  const routes = data.routes ?? [];
  const hosts = data.exposedHosts ?? [];

  return (
    <FederatedModuleCard
      title="Edge / Traffic"
      status={data.status}
      summary={`${data.ingressCount ?? 0} ingresses · ${data.exposedHostCount ?? 0} exposed hosts · ${routes.length} routes`}
    >
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-lg bg-[var(--color-bg)] p-3 text-sm">
          <div className="text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Ingresses
          </div>
          <div className="mt-2 text-xl font-semibold">{data.ingressCount ?? 0}</div>
        </div>

        <div className="rounded-lg bg-[var(--color-bg)] p-3 text-sm">
          <div className="text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Exposed hosts
          </div>
          <div className="mt-2 text-xl font-semibold">{data.exposedHostCount ?? 0}</div>
        </div>

        <div className="rounded-lg bg-[var(--color-bg)] p-3 text-sm">
          <div className="text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Routes
          </div>
          <div className="mt-2 text-xl font-semibold">{routes.length}</div>
        </div>
      </div>

      {hosts.length > 0 && (
        <div className="rounded-lg bg-[var(--color-bg)] p-3">
          <div className="mb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Hosts
          </div>
          <div className="flex flex-wrap gap-2">
            {hosts.map((host) => (
              <span
                key={host}
                className="rounded-full border border-[var(--color-border)] px-2 py-1 text-sm"
              >
                {host}
              </span>
            ))}
          </div>
        </div>
      )}

      {routes.length > 0 && (
        <div className="rounded-lg bg-[var(--color-bg)] p-3">
          <div className="mb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Route mapping
          </div>
          <div className="space-y-1">
            {routes.slice(0, 8).map((route) => (
              <div
                key={`${route.namespace}-${route.ingress}-${route.host}-${route.path}`}
                className="flex items-center justify-between gap-3 text-sm"
              >
                <span className="font-mono truncate">
                  {(route.host ?? "no-host") + route.path}
                </span>
                <span className="text-[var(--color-text-muted)]">
                  {route.service ?? "unknown-service"}:{String(route.servicePort ?? "-")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </FederatedModuleCard>
  );
}
