"use client";

import { useEffect, useState } from "react";
import { FederatedModuleCard } from "./_shared/federated-module-card";

type ObservabilityPayload = {
  status?: "ok" | "warn" | "error";
  namespaces?: string[];
  pods?: Array<{
    name: string;
    namespace: string;
    phase: string;
    node: string | null;
  }>;
  services?: Array<{
    name: string;
    namespace: string;
    clusterIP: string | null;
    ports: Array<{
      name?: string;
      port?: number;
      targetPort?: number | string;
      protocol?: string;
    }>;
  }>;
  error?: string;
  detail?: string;
};

export function ObservabilityModule() {
  const [data, setData] = useState<ObservabilityPayload | null>(null);

  useEffect(() => {
    fetch("/api/platform/observability")
      .then((r) => r.json() as Promise<ObservabilityPayload>)
      .then(setData)
      .catch(() => setData({ error: "failed" }));
  }, []);

  if (!data) {
    return <div className="rounded-xl border p-5">Observability loading...</div>;
  }

  if (data.error) {
    return <div className="rounded-xl border p-5 text-red-500">Observability error</div>;
  }

  const namespaces = data.namespaces ?? [];
  const pods = data.pods ?? [];
  const services = data.services ?? [];
  const healthyPods = pods.filter((pod) => pod.phase === "Running").length;

  return (
    <FederatedModuleCard
      title="Observability"
      status={data.status}
      summary={`${namespaces.length} namespaces · ${healthyPods}/${pods.length} pods running · ${services.length} services`}
    >
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-lg bg-[var(--color-bg)] p-3 text-sm">
          <div className="text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Namespaces
          </div>
          <div className="mt-2 text-xl font-semibold">{namespaces.length}</div>
        </div>

        <div className="rounded-lg bg-[var(--color-bg)] p-3 text-sm">
          <div className="text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Pods
          </div>
          <div className="mt-2 text-xl font-semibold">{pods.length}</div>
        </div>

        <div className="rounded-lg bg-[var(--color-bg)] p-3 text-sm">
          <div className="text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Services
          </div>
          <div className="mt-2 text-xl font-semibold">{services.length}</div>
        </div>
      </div>

      {namespaces.length > 0 && (
        <div className="rounded-lg bg-[var(--color-bg)] p-3">
          <div className="mb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Coverage
          </div>
          <div className="flex flex-wrap gap-2">
            {namespaces.map((namespace) => (
              <span
                key={namespace}
                className="rounded-full border border-[var(--color-border)] px-2 py-1 text-sm"
              >
                {namespace}
              </span>
            ))}
          </div>
        </div>
      )}

      {pods.length > 0 && (
        <div className="rounded-lg bg-[var(--color-bg)] p-3">
          <div className="mb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Pod health
          </div>
          <div className="space-y-1">
            {pods.slice(0, 8).map((pod) => (
              <div key={`${pod.namespace}-${pod.name}`} className="flex items-center justify-between gap-3 text-sm">
                <span className="font-mono">{pod.name}</span>
                <span className="text-[var(--color-text-muted)]">
                  {pod.namespace} · {pod.phase}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </FederatedModuleCard>
  );
}
