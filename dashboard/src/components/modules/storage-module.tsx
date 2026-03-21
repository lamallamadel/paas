"use client";

import { useEffect, useState } from "react";
import { FederatedModuleCard } from "./_shared/federated-module-card";

type StoragePayload = {
  status?: "ok" | "warn" | "error";
  pods?: Array<{
    name: string;
    phase: string;
    node: string | null;
  }>;
  service?: {
    name: string;
    clusterIP: string | null;
    ports?: Array<{
      name?: string;
      port?: number;
      targetPort?: number | string;
      protocol?: string;
    }>;
  };
  pvc?: Array<{
    name: string;
    status: string;
    storage: string | null;
  }>;
  error?: string;
  detail?: string;
};

export function StorageModule() {
  const [data, setData] = useState<StoragePayload | null>(null);

  useEffect(() => {
    fetch("/api/platform/storage")
      .then((r) => r.json() as Promise<StoragePayload>)
      .then(setData)
      .catch(() => setData({ error: "failed" }));
  }, []);

  if (!data) {
    return <div className="rounded-xl border p-5">Storage loading...</div>;
  }

  if (data.error) {
    return <div className="rounded-xl border p-5 text-red-500">Storage error</div>;
  }

  const pods = data.pods ?? [];
  const pvc = data.pvc ?? [];
  const ports = data.service?.ports ?? [];

  const healthyPods = pods.filter((pod) => pod.phase === "Running").length;
  const boundPvc = pvc.filter((volume) => volume.status === "Bound").length;

  return (
    <FederatedModuleCard
      title="Storage (Object Storage)"
      status={data.status}
      summary={`${healthyPods}/${pods.length} pods running · ${boundPvc}/${pvc.length} volumes bound`}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg bg-[var(--color-bg)] p-3">
          <div className="text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Runtime
          </div>
          <div className="mt-2 space-y-1 text-sm">
            <div>Pods: {pods.length}</div>
            <div>Running: {healthyPods}</div>
            <div>Service: {data.service?.name ?? "unknown"}</div>
            <div>Ports: {ports.length}</div>
          </div>
        </div>

        <div className="rounded-lg bg-[var(--color-bg)] p-3">
          <div className="text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Persistence
          </div>
          <div className="mt-2 space-y-1 text-sm">
            <div>Volumes: {pvc.length}</div>
            <div>Bound: {boundPvc}</div>
            <div>Cluster IP: {data.service?.clusterIP ?? "unknown"}</div>
          </div>
        </div>
      </div>

      {pvc.length > 0 && (
        <div className="rounded-lg bg-[var(--color-bg)] p-3">
          <div className="mb-2 text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
            Volumes
          </div>
          <div className="space-y-1">
            {pvc.map((volume) => (
              <div key={volume.name} className="flex items-center justify-between gap-3 text-sm">
                <span className="font-mono">{volume.name}</span>
                <span className="text-[var(--color-text-muted)]">
                  {volume.status} · {volume.storage ?? "unknown-size"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </FederatedModuleCard>
  );
}
