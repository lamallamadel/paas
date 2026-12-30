"use client";

import type { ProjectInfo } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { DeleteSection } from "./delete-section";
import { panel, sectionTitle } from "./detail";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const QUOTAS: Record<string, string> = {
  "requests.cpu": "CPU réservé",
  "requests.memory": "Mémoire réservée",
  "limits.cpu": "CPU maximum",
  "limits.memory": "Mémoire maximum",
  pods: "Pods",
  services: "Services réseau",
  persistentvolumeclaims: "Volumes",
};

export function ProjectSettingsView({ projectName }: { projectName: string }) {
  const { data: project, error, reload } = usePolled<ProjectInfo>(
    `/api/projects/${projectName}`,
    "Les paramètres n’ont pas pu être chargés.",
    0
  );

  if (!project) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Lecture des paramètres…" />;

  const apps = project.apps.length;
  const services = Object.values(project.services ?? {}).filter((mode) => mode !== "none").length;
  const quotas = project.quotas;
  const remaining = [
    apps > 0 && `${apps} application${apps > 1 ? "s" : ""}`,
    services > 0 && `${services} service${services > 1 ? "s" : ""}`,
  ].filter(Boolean);

  const configFields = [
    { label: "Nom", value: project.name },
    { label: "Namespace", value: project.namespace },
    { label: "Type", value: project.scope === "platform" ? "Plateforme" : "Projet" },
    { label: "Nom affiché", value: project.displayName ?? "—" },
    { label: "Description", value: project.description ?? "—" },
    { label: "Contrat", value: project.contract.split("/").pop() },
  ];

  return (
    <div className="space-y-6">
      {/* Configuration */}
      <div className={`overflow-hidden ${panel}`}>
        <div className="border-b border-[var(--color-border)] px-4 py-3">
          <h3 className={sectionTitle}>Configuration</h3>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">Elle ne se modifie pas encore depuis le dashboard.</p>
        </div>
        <div className="grid gap-4 p-4 md:grid-cols-2">
          {configFields.map((f) => (
            <div key={f.label} className={f.label === "Description" || f.label === "Contrat" ? "md:col-span-2" : ""}>
              <div className="mb-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">{f.label}</div>
              <div className="flex min-h-10 items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm font-mono [overflow-wrap:anywhere]">
                {f.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Quotas */}
      <div className={`overflow-hidden ${panel}`}>
        <div className="border-b border-[var(--color-border)] px-4 py-3">
          <h3 className={sectionTitle}>Quotas</h3>
        </div>
        {quotas && Object.keys(quotas).length > 0 ? (
          <div className="grid gap-4 p-4 md:grid-cols-2">
            {Object.entries(quotas).map(([key, value]) => (
              <div key={key}>
                <div className="mb-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-muted)]">{QUOTAS[key] ?? key}</div>
                <div className="flex min-h-10 items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 text-sm font-mono">
                  {value}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-8 text-center">
            <p className="text-sm text-[var(--color-text-muted)]">Aucun quota</p>
          </div>
        )}
      </div>

      <DeleteSection
        kind="project"
        name={projectName}
        after="/projects"
        blocked={remaining.length > 0 ? `Retirez d’abord ce que le projet contient : ${remaining.join(" et ")}.` : null}
        consequence="Le namespace et tout ce qu’il contient seront effacés, y compris les données des services dédiés déjà retirés du projet."
      />
    </div>
  );
}
