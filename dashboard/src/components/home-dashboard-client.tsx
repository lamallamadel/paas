"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { RefreshCw } from "lucide-react";
import { HealthStrip } from "@/components/health-strip";
import { ProjectCard } from "@/components/project-card";
import { RecentOperations } from "@/components/recent-operations";
import { ErrorPanel, LoadingPanel } from "@/components/ui-state";
import { canPerformAction } from "@/lib/permissions";
import { appState, describeIssue, projectState, sortByUrgency } from "@/lib/project-health";
import { useProjects } from "@/lib/use-projects";
import { secondaryButton } from "./detail";

export function HomeDashboardClient() {
  const { data: session } = useSession();
  const { names, projects, error, loading, reload } = useProjects();

  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  if (!names) return <LoadingPanel message="Lecture de l’état de la plateforme…" />;

  const canCreate = canPerformAction("project:create", session?.roles);
  const sortedProjects = sortByUrgency(projects);
  const apps = projects.flatMap((project) => project.apps.map((app) => appState(project, app).state));
  const runningApps = apps.filter((state) => state === "running").length;
  const errorApps = apps.filter((state) => state === "error").length;
  const totalServices = projects.reduce(
    (sum, project) => sum + Object.values(project.services || {}).filter((mode) => mode !== "none").length,
    0
  );
  const needsAttention = sortedProjects.filter((project) => !["running", "idle"].includes(projectState(project)));

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-6 shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="text-ui-section">Plan de contrôle</div>
            <h1 className="text-3xl font-semibold tracking-tight">Vue d’ensemble</h1>
            <p className="max-w-2xl text-sm text-[var(--color-text-muted)]">
              Vos projets, la santé de la plateforme et ce qui demande votre attention.
            </p>
          </div>
          <button type="button" onClick={reload} disabled={loading} className={secondaryButton}>
            <RefreshCw aria-hidden="true" size={14} className={loading ? "motion-safe:animate-spin" : ""} />
            Actualiser
          </button>
        </div>

        <div className="mt-4">
          <HealthStrip />
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric label="Projets" value={names.length} />
          <Metric label="Applications" value={apps.length} />
          <Metric label="En ligne" value={runningApps} tone="success" />
          <Metric label="Services" value={totalServices} tone="accent" />
          <Metric label="En erreur" value={errorApps} tone={errorApps > 0 ? "error" : "default"} />
        </div>
      </section>

      {needsAttention.length > 0 && (
        <section className="rounded-2xl border border-amber-500/20 bg-[var(--color-warning-highlight)]/35 p-5">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.18em] text-amber-300/80">
                File des priorités
              </div>
              <h2 className="mt-1 text-lg font-semibold text-amber-300">À vérifier</h2>
              <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                Ces projets ne fonctionnent pas entièrement : commencez par eux.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {needsAttention.map((project) => (
              <div key={project.name}>
                <ProjectCard project={project} />
                <p className="mt-2 px-1 text-xs text-amber-300 [overflow-wrap:anywhere]">{describeIssue(project)}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Projets</h2>
          <Link
            href="/projects"
            className="text-sm text-[var(--color-accent)] hover:underline"
          >
            Tout voir
          </Link>
        </div>
        {names.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
             <div className="text-[var(--color-text-muted)] mb-2">Aucun projet pour le moment.</div>
             <div className="text-xs text-[var(--color-text-muted)] opacity-70">
                Créez un premier projet pour déployer une application et ses services.
             </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {sortedProjects.map((project) => (
              <ProjectCard key={project.name} project={project} />
            ))}
            {names.slice(projects.length).map((name) => (
              <div
                key={name}
                className="animate-pulse rounded-lg border border-l-4 border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-text-muted)]"
              >
                {name}
              </div>
            ))}
          </div>
        )}
      </section>

      <RecentOperations />

      <section>
        <h2 className="text-lg font-semibold mb-3">Accès rapides</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <QuickLink
            href="/projects"
            label="Tous les projets"
            description={`${names.length} projet${names.length > 1 ? "s" : ""}`}
          />
          <QuickLink
            href="/infrastructure"
            label="Infrastructure"
            description="Santé et composants"
          />
          {canCreate && (
            <QuickLink
              href="/projects/new"
              label="Créer un projet"
              description="Définir un nouveau contrat de projet"
            />
          )}
        </div>
      </section>
    </div>
  );
}

function Metric({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "success" | "accent" | "error";
}) {
  const toneClass =
    tone === "success"
      ? "border-emerald-500/20 bg-emerald-500/5"
      : tone === "accent"
        ? "border-[var(--color-accent)]/20 bg-[var(--color-accent)]/8"
        : tone === "error"
          ? "border-red-500/20 bg-red-500/5"
          : "border-[var(--color-border)] bg-[var(--color-surface)]/55";

  return (
    <div className={`rounded-xl border p-4 ${toneClass}`}>
      <div className="text-ui-label text-[var(--color-text-muted)] text-[10px] uppercase tracking-wider font-medium">{label}</div>
      <div className="text-ui-metric mt-2 text-3xl font-semibold">{value}</div>
    </div>
  );
}

function QuickLink({
  href,
  label,
  description,
}: {
  href: string;
  label: string;
  description: string;
}) {
  return (
    <Link
      href={href}
      className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:bg-[var(--color-surface-hover)] transition-colors shadow-[var(--shadow-sm)] group"
    >
      <div className="text-sm font-semibold group-hover:text-[var(--color-accent)] transition-colors">{label}</div>
      <div className="mt-1 text-xs leading-5 text-[var(--color-text-muted)]">
        {description}
      </div>
    </Link>
  );
}
