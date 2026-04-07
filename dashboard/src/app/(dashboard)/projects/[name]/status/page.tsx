"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { ProjectStatusPayload } from "@/lib/types";
import { StatusBadge } from "@/components/status-badge";

export default function ProjectStatusPage() {
  const params = useParams();
  const name = params.name as string;
  const [payload, setPayload] = useState<ProjectStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const res = await fetch(`/api/projects/${name}/status`, {
          cache: "no-store",
        });
        if (res.ok && active) setPayload(await res.json());
      } catch {
        // ignore
      } finally {
        if (active) setLoading(false);
      }
    };
    refresh();
    const timer = setInterval(refresh, 10_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [name]);

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
        <div className="inline-block w-5 h-5 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          Loading status...
        </p>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="text-center text-[var(--color-text-muted)]">
        Failed to load project status.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="text-lg font-semibold">{payload.name}</h2>
        <StatusBadge status={payload.status} />
      </div>

      {payload.warnings?.map((w) => (
        <div
          key={w}
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          {w}
        </div>
      ))}

      <Section title="Deployments" count={payload.deployments.length}>
        {payload.deployments.map((d) => (
          <div
            key={d.name}
            className="flex justify-between items-center text-sm border-b border-[var(--color-border)] py-2 last:border-0"
          >
            <span className="font-mono text-xs">{d.name}</span>
            <span className="text-[var(--color-text-muted)]">
              {d.readyReplicas}/{d.replicas} ready
            </span>
          </div>
        ))}
      </Section>

      <Section title="Pods" count={payload.pods.length}>
        {payload.pods.map((p) => (
          <div
            key={p.name}
            className="flex justify-between items-center text-sm border-b border-[var(--color-border)] py-2 last:border-0"
          >
            <span className="font-mono text-xs truncate">{p.name}</span>
            <span className="text-[var(--color-text-muted)] shrink-0 ml-2">
              {p.phase} · {p.readyContainers}/{p.totalContainers}
              {p.restartCount > 0 && ` · ${p.restartCount} restarts`}
            </span>
          </div>
        ))}
      </Section>

      <Section title="Services" count={payload.services.length}>
        {payload.services.map((s) => (
          <div
            key={s.name}
            className="flex justify-between items-center text-sm border-b border-[var(--color-border)] py-2 last:border-0"
          >
            <span className="font-mono text-xs">{s.name}</span>
            <span className="text-[var(--color-text-muted)]">
              {s.clusterIP} · {s.ports.map((p) => `${p.port}`).join(", ")}
            </span>
          </div>
        ))}
      </Section>

      <Section title="Ingresses" count={payload.ingresses.length}>
        {payload.ingresses.map((i) => (
          <div
            key={i.name}
            className="flex justify-between items-center text-sm border-b border-[var(--color-border)] py-2 last:border-0"
          >
            <span className="font-mono text-xs">{i.name}</span>
            <span className="text-[var(--color-text-muted)]">
              {i.hosts.join(", ")}
            </span>
          </div>
        ))}
      </Section>

      <Section title="PVCs" count={payload.pvcs.length}>
        {payload.pvcs.map((pvc) => (
          <div
            key={pvc.name}
            className="flex justify-between items-center text-sm border-b border-[var(--color-border)] py-2 last:border-0"
          >
            <span className="font-mono text-xs">{pvc.name}</span>
            <span className="text-[var(--color-text-muted)]">
              {pvc.status} · {pvc.capacity}
            </span>
          </div>
        ))}
      </Section>
    </div>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <h3 className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] mb-2">
        {title} ({count})
      </h3>
      {count === 0 ? (
        <p className="text-sm text-[var(--color-text-muted)]">None</p>
      ) : (
        children
      )}
    </div>
  );
}
