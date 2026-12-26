"use client";

import type { ProjectInfo } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { AddServiceButton } from "./add-service-button";
import { panel } from "./project-list";
import { activeServices, ServiceRows } from "./project-resources";
import { ErrorPanel, LoadingPanel } from "./ui-state";

export function ProjectServicesClient({ name }: { name: string }) {
  const { data: project, error, reload } = usePolled<ProjectInfo>(
    `/api/projects/${name}`,
    "Les services n’ont pas pu être chargés."
  );

  if (!project) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;
  const services = activeServices(project);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-tight">Services</h1>
          <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
            Un ajout ou une suppression s’applique au prochain déploiement du projet.
          </p>
        </div>
        <AddServiceButton projectName={name} existingServices={services} onAdded={reload} />
      </div>
      {services.length === 0 ? (
        <p className={`p-6 text-sm text-[var(--color-text-muted)] ${panel}`}>
          Ajoutez une base de données, un cache ou un autre service à ce projet.
        </p>
      ) : (
        <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>
          <ServiceRows project={project} />
        </ul>
      )}
    </div>
  );
}
