"use client";

import { readableWarning } from "@/lib/project-health";
import type { ProjectStatusPayload } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { Issues, PodList, Replicas, row, Section } from "./detail";
import { ErrorPanel, LoadingPanel } from "./ui-state";

/** Everything the cluster runs for a project, as opposed to what its contract asks for. */
export function ProjectStatusView({ name }: { name: string }) {
  const { data, error, reload } = usePolled<ProjectStatusPayload>(
    `/api/projects/${name}/status`,
    "L’état du projet n’a pas pu être chargé."
  );

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  const warnings = (data.warnings ?? []).map(readableWarning);
  // An empty list proves nothing when the cluster did not answer.
  const none = (text: string) => (warnings.length > 0 ? "Information non disponible." : text);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight">État</h1>
        <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
          Ce qui tourne dans le namespace {data.namespace}.
        </p>
      </div>

      <Issues
        items={[
          ...warnings,
          ...(error ? ["La dernière actualisation a échoué : ces informations peuvent être périmées."] : []),
        ]}
      />

      <Section title="Déploiements" empty={data.deployments.length === 0 && none("Aucun déploiement.")}>
        {data.deployments.map((item) => (
          <Resource key={item.name} name={item.name}>
            <Replicas value={`${item.readyReplicas}/${item.replicas}`} />
          </Resource>
        ))}
      </Section>
      <PodList pods={data.pods} />
      <Section title="Services réseau" empty={data.services.length === 0 && none("Aucun service réseau.")}>
        {data.services.map((item) => (
          <Resource key={item.name} name={item.name}>
            {[item.clusterIP === "None" ? "Sans IP" : item.clusterIP, item.ports.map((port) => port.port).filter(Boolean).join(", ")].filter(Boolean).join(" : ")}
          </Resource>
        ))}
      </Section>
      <Section title="Adresses publiées" empty={data.ingresses.length === 0 && none("Aucune adresse publiée.")}>
        {data.ingresses.map((item) => (
          <Resource key={item.name} name={item.name}>
            {item.hosts.join(", ") || "Sans nom d’hôte"}
          </Resource>
        ))}
      </Section>
      <Section title="Volumes" empty={data.pvcs.length === 0 && none("Aucun volume.")}>
        {data.pvcs.map((item) => (
          <Resource key={item.name} name={item.name}>
            {[item.capacity, item.status === "Bound" ? "Attaché" : item.status].filter(Boolean).join(", ")}
          </Resource>
        ))}
      </Section>
    </div>
  );
}

function Resource({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <li className={`${row} flex-wrap gap-y-1`}>
      <span className="min-w-0 font-mono text-[13px] [overflow-wrap:anywhere]">{name}</span>
      <span className="text-[var(--color-text-muted)] [overflow-wrap:anywhere]">{children}</span>
    </li>
  );
}
