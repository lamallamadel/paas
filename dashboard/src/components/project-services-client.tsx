"use client";

import Link from "next/link";
import { Database } from "lucide-react";
import { AddServiceButton } from "@/components/add-service-button";
import { servicePods, serviceState } from "@/lib/project-health";
import type { ProjectInfo } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { SERVICE_MODES, SERVICES } from "./detail";
import { StatusBadge } from "./status-badge";
import { EmptyState, ErrorPanel, LoadingPanel } from "./ui-state";

const HOSTED: Record<string, string> = {
  keycloak: "Un realm réservé au projet, sur le Keycloak de la plateforme.",
  s3: "Un bucket réservé au projet, chez OVHcloud.",
};

export function ProjectServicesClient({ name }: { name: string }) {
  const { data: project, error, reload } = usePolled<ProjectInfo>(
    `/api/projects/${name}`,
    "Les services n’ont pas pu être chargés."
  );

  if (!project) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message="Lecture des services…" />;

  const serviceEntries = Object.entries(project.services || {});
  const activeServices = serviceEntries.filter(([, mode]) => mode !== "none");
  const configuredTypes = activeServices.map(([svc]) => svc);

  return (
    <div className="space-y-4 animate-in fade-in duration-500">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Services ({activeServices.length})</h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Un ajout ou une suppression s’applique au prochain déploiement du projet.
          </p>
        </div>
        <AddServiceButton projectName={name} existingServices={configuredTypes} onAdded={reload} />
      </div>

      {activeServices.length === 0 ? (
        <EmptyState
          icon={<Database className="h-10 w-10 text-[var(--color-text-muted)] opacity-50" />}
          title="Aucun service"
          message="Ajoutez une base de données, un cache ou un autre service à ce projet."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {activeServices.map(([svc, mode]) => {
            const state = serviceState(project, svc);
            const pods = servicePods(project, svc);

            return (
              <Link
                key={svc}
                href={`/projects/${name}/services/${svc}`}
                className="group rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-sm)] hover:border-[var(--color-accent)]/30 transition-all hover:shadow-md"
              >
                <div className="flex items-start gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--color-accent)]/10 text-sm font-bold text-[var(--color-accent)] transition-colors group-hover:bg-[var(--color-accent)]/20">
                    {SERVICES[svc]?.icon ?? svc.slice(0, 2).toUpperCase()}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-lg font-semibold group-hover:text-[var(--color-accent)] transition-colors">
                        {SERVICES[svc]?.label ?? svc}
                      </h3>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-[var(--color-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-text-faint)] uppercase tracking-wide">
                          {SERVICES[svc]?.category ?? "Service"}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            mode === "dedicated"
                              ? "bg-violet-500/10 text-violet-300 border-violet-500/20"
                              : "bg-sky-500/10 text-sky-300 border-sky-500/20"
                          }`}
                        >
                          {SERVICE_MODES[mode] ?? mode}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)] leading-relaxed">
                      {HOSTED[svc] ?? "Une instance réservée au projet, avec son propre stockage."}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4">
                  <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                    {state ? <StatusBadge status={state} /> : "Hébergé en dehors du projet"}
                    {pods.length > 0 && `${pods.length} pod${pods.length > 1 ? "s" : ""}`}
                  </div>
                  <span className="text-xs font-medium text-[var(--color-accent)]">Gérer →</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
