"use client";

import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { HealthStrip } from "@/components/health-strip";
import { NewProjectLink, panel, ProjectList } from "@/components/project-list";
import { RecentOperations } from "@/components/recent-operations";
import { sortByUrgency, summarizeProjects } from "@/lib/project-health";
import { useProjects } from "@/lib/use-projects";

export function HomeDashboardClient() {
  const { names, projects, error, loading, reload } = useProjects();
  const title = error
    ? "Projets indisponibles"
    : names
      ? summarizeProjects(projects, names.length).title
      : "Chargement…";

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <h1 className="text-[28px] font-semibold leading-tight" aria-live="polite">
          {title}
        </h1>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={reload}
            disabled={loading}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border)] px-4 text-sm font-medium transition-colors hover:bg-[var(--color-surface-hover)] disabled:cursor-default disabled:opacity-60"
          >
            <RefreshCw aria-hidden="true" size={16} className={loading ? "motion-safe:animate-spin" : ""} />
            Actualiser
          </button>
          <NewProjectLink />
        </div>
      </div>

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="home-projects" className="min-w-0">
          <h2 id="home-projects" className="pb-3 text-base font-semibold">
            Projets
          </h2>
          {error ? (
            <p role="alert" className={`p-6 text-sm ${panel}`}>
              {error}
            </p>
          ) : names?.length === 0 ? (
            <p className={`p-6 text-sm text-[var(--color-text-muted)] ${panel}`}>
              Créez un premier projet pour déployer une application et ses services.
            </p>
          ) : (
            <ProjectList projects={sortByUrgency(projects)} waiting={names && names.slice(projects.length)} />
          )}
        </section>

        <div className="grid min-w-0 content-start gap-10 md:grid-cols-2 xl:grid-cols-1">
          <RecentOperations />
          <section aria-labelledby="platform-health">
            <div className="flex items-baseline justify-between gap-4 pb-2">
              <h2 id="platform-health" className="text-base font-semibold">
                Plateforme
              </h2>
              <Link href="/infrastructure" className="text-sm text-[var(--color-primary)] hover:underline">
                Détails
              </Link>
            </div>
            <HealthStrip />
          </section>
        </div>
      </div>
    </div>
  );
}
