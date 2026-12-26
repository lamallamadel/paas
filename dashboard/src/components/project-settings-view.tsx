"use client";

import type { ProjectInfo } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { DeleteSection } from "./delete-section";
import { Details } from "./detail";
import { activeServices } from "./project-resources";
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

  if (!project) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  const apps = project.apps.length;
  const services = activeServices(project).length;
  const quotas = Object.entries(project.quotas ?? {});
  const remaining = [
    apps > 0 && `${apps} application${apps > 1 ? "s" : ""}`,
    services > 0 && `${services} service${services > 1 ? "s" : ""}`,
  ].filter(Boolean);

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight">Paramètres</h1>
        <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
          Définis dans <code className="font-mono text-[13px]">{project.contract.split("/").pop()}</code>. Ils ne se
          modifient pas encore depuis le dashboard.
        </p>
      </div>

      <Details
        title="Projet"
        rows={[
          ["Nom affiché", project.displayName],
          ["Description", project.description],
          ["Namespace", <code key="namespace" className="text-[13px]">{project.namespace}</code>],
          ["Type", project.scope === "platform" ? "Plateforme" : "Projet"],
        ]}
      />
      <Details title="Quotas" rows={quotas.map(([key, value]) => [QUOTAS[key] ?? key, value])} />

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
