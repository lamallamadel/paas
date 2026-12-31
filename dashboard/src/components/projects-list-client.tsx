"use client";

import { useState } from "react";
import { NewProjectLink, panel, ProjectList } from "@/components/project-list";
import type { ProjectInfo } from "@/lib/types";
import { useAccess } from "@/lib/use-access";
import { useProjects } from "@/lib/use-projects";

function matches(query: string, ...values: Array<string | null | undefined>) {
  return values.some((value) => value?.toLowerCase().includes(query));
}

export function ProjectsListClient() {
  const { names, projects, error, reload } = useProjects();
  const { can } = useAccess();
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();

  const shown = projects
    .filter((p: ProjectInfo) => matches(query, p.name, p.displayName, p.description, p.namespace, ...(p.apps ?? [])))
    .sort((a, b) => (a.displayName || a.name).localeCompare(b.displayName || b.name));
  const waiting = names && names.slice(projects.length).filter((name) => matches(query, name));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-semibold leading-tight">Projets</h1>
        <NewProjectLink />
      </div>

      {error ? (
        <div role="alert" className={`flex flex-wrap items-center justify-between gap-4 p-6 text-sm ${panel}`}>
          <p>{error}</p>
          <button
            type="button"
            onClick={reload}
            className="min-h-11 cursor-pointer rounded-lg border border-[var(--color-border)] px-4 text-sm font-medium transition-colors hover:bg-[var(--color-surface-hover)]"
          >
            Réessayer
          </button>
        </div>
      ) : names?.length === 0 ? (
        <p className={`p-6 text-sm text-[var(--color-text-muted)] ${panel}`}>
          {can("project:create")
            ? "Créez un premier projet pour déployer une application et ses services."
            : "Vous n’êtes encore membre d’aucun projet. Demandez à un propriétaire de vous ajouter."}
        </p>
      ) : (
        <>
          <div>
            <label htmlFor="project-search" className="mb-2 block text-sm font-medium">
              Rechercher un projet ou une application
            </label>
            <input
              id="project-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-11 w-full max-w-md rounded-lg border border-[var(--color-text-muted)] bg-[var(--color-surface)] px-3 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            />
          </div>
          {waiting?.length === 0 && shown.length === 0 ? (
            <p role="status" className={`p-6 text-sm text-[var(--color-text-muted)] ${panel}`}>
              Aucun projet ne correspond à « {search.trim()} ».
            </p>
          ) : (
            <ProjectList projects={shown} waiting={waiting} />
          )}
        </>
      )}
    </div>
  );
}
