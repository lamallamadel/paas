"use client";

import Link from "next/link";
import { projectState } from "@/lib/project-health";
import type { ProjectInfo } from "@/lib/types";
import { SERVICE_MODES, SERVICES } from "./detail";

const statusBorder = {
  running: "border-l-emerald-500",
  pending: "border-l-amber-500",
  error: "border-l-red-500",
  unknown: "border-l-zinc-500",
  idle: "border-l-zinc-500",
} as const;

const statusDot = {
  running: "bg-emerald-400",
  pending: "bg-amber-400",
  error: "bg-red-400",
  unknown: "bg-zinc-400",
  idle: "bg-zinc-500",
} as const;

export function ProjectCard({ project }: { project: ProjectInfo }) {
  const state = projectState(project);
  const appCount = project.apps?.length ?? 0;
  const serviceEntries = Object.entries(project.services || {}).filter(
    ([, mode]) => mode !== "none"
  );

  return (
    <Link
      href={`/projects/${project.name}`}
      className={`block rounded-lg border border-[var(--color-border)] border-l-4 ${statusBorder[state]} bg-[var(--color-surface)] p-4 hover:bg-[var(--color-surface-hover)] hover:border-[var(--color-accent)]/40 hover:border-l-4 ${statusBorder[state]} transition-all shadow-[var(--shadow-sm)]`}
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={`inline-block h-2 w-2 shrink-0 rounded-full ${statusDot[state]} ${state === "running" ? "animate-pulse" : ""}`}
            />
            <h3 className="text-base font-semibold truncate">
              {project.displayName || project.name}
            </h3>
          </div>
          {project.description && (
            <p className="mt-1 text-xs text-[var(--color-text-muted)] truncate ml-4">
              {project.description}
            </p>
          )}
        </div>
        <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--color-text-muted)]">
          {project.scope === "project" ? "projet" : project.scope}
        </span>
      </div>

      {/* Stat chips */}
      <div className="mt-3 flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary-highlight)] px-2 py-0.5 text-xs font-medium text-[var(--color-primary)]">
          {appCount} application{appCount > 1 ? "s" : ""}
        </span>
        {serviceEntries.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--color-accent)]">
            {serviceEntries.length} service{serviceEntries.length > 1 ? "s" : ""}
          </span>
        )}
      </div>

      <div className="mt-2 text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--color-text-faint)]">
        {project.namespace}
      </div>

      {/* Tags */}
      <div className="mt-3 flex items-center gap-1.5 flex-wrap">
        {project.apps?.map((appName) => (
          <span
            key={appName}
            className="px-1.5 py-0.5 rounded bg-[var(--color-bg)] text-xs text-[var(--color-text-muted)] border border-[var(--color-border)]"
          >
            {appName}
          </span>
        ))}
        {serviceEntries.map(([svc, mode]) => (
          <span
            key={svc}
            className="px-1.5 py-0.5 rounded bg-[var(--color-accent)]/10 text-xs text-[var(--color-accent)] border border-[var(--color-accent)]/20"
          >
            {SERVICES[svc]?.label ?? svc}
            <span className="ml-1 opacity-60">{SERVICE_MODES[mode as string] ?? mode}</span>
          </span>
        ))}
      </div>
    </Link>
  );
}
