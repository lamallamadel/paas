"use client";

import { useParams } from "next/navigation";
import { panel, sectionTitle, Warnings } from "@/components/detail";
import { StatusBadge } from "@/components/status-badge";
import { ErrorPanel, LoadingPanel } from "@/components/ui-state";
import { readableWarning } from "@/lib/project-health";
import type { ProjectStatusPayload } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";

export default function ProjectStatusPage() {
  const name = useParams().name as string;
  const { data: payload, error, reload } = usePolled<ProjectStatusPayload>(
    `/api/projects/${name}/status`,
    "L’état du projet n’a pas pu être chargé."
  );

  if (!payload) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Lecture de l’état…" />;

  const warnings = (payload.warnings ?? []).map(readableWarning);
  if (error) warnings.push("La dernière actualisation a échoué : ces informations peuvent être périmées.");
  const idle = payload.status === "unknown" && (payload.warnings ?? []).length === 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="text-lg font-semibold">{payload.name}</h2>
        <StatusBadge status={idle ? "idle" : payload.status} />
      </div>

      <Warnings items={warnings} />

      <Section title="Déploiements" count={payload.deployments.length}>
        {payload.deployments.map((d) => (
          <div
            key={d.name}
            className="flex flex-wrap justify-between items-center gap-x-4 text-sm border-b border-[var(--color-border)] py-2 last:border-0"
          >
            <span className="font-mono text-xs">{d.name}</span>
            <span className="text-[var(--color-text-muted)]">
              {d.readyReplicas}/{d.replicas} prêtes
            </span>
          </div>
        ))}
      </Section>

      <Section title="Pods" count={payload.pods.length}>
        {payload.pods.map((p) => (
          <div
            key={p.name}
            className="flex flex-wrap justify-between items-center gap-x-4 text-sm border-b border-[var(--color-border)] py-2 last:border-0"
          >
            <span className="min-w-0 font-mono text-xs [overflow-wrap:anywhere]">{p.name}</span>
            <span className="text-[var(--color-text-muted)]">
              {p.waitingReason ?? p.phase} · {p.readyContainers}/{p.totalContainers}
              {p.restartCount > 0 && ` · ${p.restartCount} redémarrage${p.restartCount > 1 ? "s" : ""}`}
            </span>
          </div>
        ))}
      </Section>

      <Section title="Services réseau" count={payload.services.length}>
        {payload.services.map((s) => (
          <div
            key={s.name}
            className="flex flex-wrap justify-between items-center gap-x-4 text-sm border-b border-[var(--color-border)] py-2 last:border-0"
          >
            <span className="font-mono text-xs">{s.name}</span>
            <span className="text-[var(--color-text-muted)]">
              {s.clusterIP} · {s.ports.map((p) => `${p.port}`).join(", ")}
            </span>
          </div>
        ))}
      </Section>

      <Section title="Adresses publiques" count={payload.ingresses.length}>
        {payload.ingresses.map((i) => (
          <div
            key={i.name}
            className="flex flex-wrap justify-between items-center gap-x-4 text-sm border-b border-[var(--color-border)] py-2 last:border-0"
          >
            <span className="font-mono text-xs">{i.name}</span>
            <span className="text-[var(--color-text-muted)]">
              {i.hosts.join(", ")}
            </span>
          </div>
        ))}
      </Section>

      <Section title="Volumes" count={payload.pvcs.length}>
        {payload.pvcs.map((pvc) => (
          <div
            key={pvc.name}
            className="flex flex-wrap justify-between items-center gap-x-4 text-sm border-b border-[var(--color-border)] py-2 last:border-0"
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
    <div className={`p-4 ${panel}`}>
      <h3 className={`mb-2 ${sectionTitle}`}>
        {title} ({count})
      </h3>
      {count === 0 ? (
        <p className="text-sm text-[var(--color-text-muted)]">Aucun</p>
      ) : (
        children
      )}
    </div>
  );
}
