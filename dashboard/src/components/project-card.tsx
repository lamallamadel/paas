"use client";

import Link from "next/link";
import type { ProjectInfo } from "@/lib/types";
import { StatusBadge } from "./status-badge";

export function ProjectCard({ project }: { project: ProjectInfo }) {
  const appCount = project.apps?.length ?? 0;
  const serviceEntries = Object.entries(project.services || {}).filter(
    ([, mode]) => mode !== "none"
  );

  return (
    <Link
      href={`/projects/${project.name}`}
      className="block rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:bg-[var(--color-surface-hover)] hover:border-[var(--color-accent)]/40 transition-all"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold truncate">
              {project.displayName || project.name}
            </h3>
            <StatusBadge status={project.status} />
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {project.namespace}
          </p>
          {project.description && (
            <p className="mt-1 text-xs text-[var(--color-text-muted)] truncate">
              {project.description}
            </p>
          )}
        </div>
        <div className="text-right text-sm text-[var(--color-text-muted)] shrink-0">
          <div>
            {appCount} app{appCount !== 1 ? "s" : ""}
          </div>
          <div className="text-xs mt-0.5">{project.scope}</div>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2 flex-wrap">
        {project.apps?.map((appName) => (
          <span
            key={appName}
            className="px-2 py-0.5 rounded bg-[var(--color-bg)] text-xs text-[var(--color-text-muted)] border border-[var(--color-border)]"
          >
            {appName}
          </span>
        ))}
        {serviceEntries.map(([svc, mode]) => (
          <span
            key={svc}
            className="px-2 py-0.5 rounded bg-[var(--color-accent)]/10 text-xs text-[var(--color-accent)] border border-[var(--color-accent)]/30"
          >
            {svc}: {mode}
          </span>
        ))}
      </div>
    </Link>
  );
}
