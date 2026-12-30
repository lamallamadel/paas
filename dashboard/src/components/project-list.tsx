"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { Plus } from "lucide-react";
import { canPerformAction } from "@/lib/permissions";
import { appState, describeIssue, projectState } from "@/lib/project-health";
import type { ProjectInfo } from "@/lib/types";
import { HealthTag, HealthText } from "./status-text";

export const panel =
  "overflow-hidden rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)]";

const rowGrid = "sm:grid sm:grid-cols-[minmax(0,1fr)_7rem_5.5rem_5.5rem] sm:items-center sm:gap-4";

function count(value: number, singular: string) {
  return `${value} ${singular}${value > 1 ? "s" : ""}`;
}

export function NewProjectLink() {
  const { data: session } = useSession();
  if (!canPerformAction("project:create", session?.roles)) return null;
  return (
    <Link
      href="/projects/new"
      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-text-inverse)] transition-colors hover:bg-[var(--color-primary-hover)]"
    >
      <Plus aria-hidden="true" size={16} />
      Nouveau projet
    </Link>
  );
}

/** `waiting` holds the names of the projects that are still loading, null before the list is known. */
export function ProjectList({ projects, waiting }: { projects: ProjectInfo[]; waiting: string[] | null }) {
  return (
    <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>
      {projects.map((project) => (
        <ProjectRow key={project.name} project={project} />
      ))}
      {waiting === null ? (
        <li className="px-5 py-4 text-sm text-[var(--color-text-muted)]">Chargement des projets…</li>
      ) : (
        waiting.map((name) => (
          <li key={name} className={`px-5 py-4 text-[var(--color-text-muted)] ${rowGrid}`}>
            <span className="block text-[15px]">{name}</span>
            <span className="text-sm">Vérification…</span>
          </li>
        ))
      )}
    </ul>
  );
}

function ProjectRow({ project }: { project: ProjectInfo }) {
  const issue = describeIssue(project);
  const services = Object.values(project.services ?? {}).filter((mode) => mode !== "none").length;

  return (
    <li>
      <Link
        href={`/projects/${project.name}`}
        className={`block px-5 py-4 transition-colors hover:bg-[var(--color-surface-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)] ${rowGrid}`}
      >
        <span className="block min-w-0">
          <span className="block truncate text-[15px] font-medium">{project.displayName || project.name}</span>
          {(issue || project.description) && (
            <span
              className="mt-0.5 line-clamp-2 text-sm text-[var(--color-text-muted)]"
              title={issue ?? undefined}
            >
              {issue ?? project.description}
            </span>
          )}
          {(project.apps?.length ?? 0) > 0 && (
            <span className="mt-2.5 flex flex-wrap gap-1.5">
              {project.apps.map((app) => (
                <HealthTag key={app} state={appState(project, app).state}>
                  {app}
                </HealthTag>
              ))}
            </span>
          )}
        </span>
        <span className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--color-text-muted)] sm:contents">
          <span className="text-[var(--color-text)]">
            <HealthText state={projectState(project)} />
          </span>
          <span className="whitespace-nowrap">{count(project.apps?.length ?? 0, "app")}</span>
          <span className="whitespace-nowrap">{count(services, "service")}</span>
        </span>
      </Link>
    </li>
  );
}
