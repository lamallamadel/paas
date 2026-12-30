"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { FolderKanban, Plus } from "lucide-react";
import { ProjectCard } from "@/components/project-card";
import { EmptyState, ErrorPanel, LoadingPanel } from "@/components/ui-state";
import { canPerformAction } from "@/lib/permissions";
import { useProjects } from "@/lib/use-projects";
import { primaryButton } from "./detail";

export function ProjectsListClient() {
  const { data: session } = useSession();
  const query = (useSearchParams().get("q") ?? "").trim().toLowerCase();
  const { names, projects: loaded, error, loading, reload } = useProjects();

  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  if (!names) return <LoadingPanel message="Lecture des projets…" />;

  const canCreate = canPerformAction("project:create", session?.roles);
  const projects = loaded
    .filter(({ name, displayName, apps }) =>
      [name, displayName ?? "", ...apps].some((text) => text.toLowerCase().includes(query))
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Projets</h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {query ? (
              <>
                {projects.length} résultat{projects.length > 1 ? "s" : ""} pour « {query} » ·{" "}
                <Link href="/projects" className="text-[var(--color-accent)] hover:underline">
                  tout afficher
                </Link>
              </>
            ) : (
              `${names.length} projet${names.length > 1 ? "s" : ""}`
            )}
          </p>
        </div>
        {canCreate && (
          <Link
            href="/projects/new"
            className={primaryButton}
          >
            <Plus className="h-4 w-4" />
            Créer un projet
          </Link>
        )}
      </div>

      {names.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-10 w-10 text-[var(--color-text-muted)] opacity-50" />}
          title="Aucun projet"
          message="Créez un premier projet pour déployer une application et ses services."
          action={
            canCreate && (
              <Link
                href="/projects/new"
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium hover:bg-[var(--color-surface-hover)] transition-colors"
              >
                Créer le premier projet
              </Link>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <ProjectCard key={project.name} project={project} />
          ))}
          {loading && !query && (
            <div className="animate-pulse rounded-lg border border-l-4 border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-text-muted)]">
              {names[loaded.length] ?? "Chargement…"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
