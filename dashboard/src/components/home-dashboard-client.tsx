"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus, RefreshCw } from "lucide-react";
import { HealthStrip } from "@/components/health-strip";
import { RecentOperations } from "@/components/recent-operations";
import { StatusText, type StatusTone } from "@/components/status-text";
import { describeIssue, sortByUrgency, STATUS_LABELS, summarizeProjects } from "@/lib/home-summary";
import type { AppStatus, ProjectInfo, ProjectListPayload } from "@/lib/types";
import { apiGet } from "@/lib/ui-api";

const STATUS_TONES: Record<AppStatus, StatusTone> = {
  running: "ok",
  pending: "attention",
  error: "error",
  unknown: "unknown",
};

const rowGrid = "sm:grid sm:grid-cols-[minmax(0,1fr)_7rem_5.5rem_5.5rem] sm:items-center sm:gap-4";

function count(value: number, singular: string) {
  return `${value} ${singular}${value > 1 ? "s" : ""}`;
}

export function HomeDashboardClient() {
  const [names, setNames] = useState<string[] | null>(null);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const run = useRef(0);

  const load = useCallback(async () => {
    const current = ++run.current;
    const stale = () => current !== run.current;
    setLoading(true);
    setError(null);

    try {
      const list = await apiGet<ProjectListPayload>("/api/projects");
      if (stale()) return;
      const items = (list.items ?? []).filter((item) => item.projectName || item.name);
      setNames(items.map((item) => item.projectName || item.name));

      const loaded: ProjectInfo[] = [];
      // One at a time: each detail makes the control plane run kubectl.
      for (const item of items) {
        const name = item.projectName || item.name;
        let detail: ProjectInfo;
        try {
          detail = await apiGet<ProjectInfo>(`/api/projects/${encodeURIComponent(name)}`);
        } catch {
          detail = {
            name,
            namespace: "",
            scope: "project",
            contract: "",
            apps: [],
            services: {},
            warnings: ["Impossible de charger ce projet"],
            status: "unknown",
            live: { deployments: [], pods: [], services: [], ingresses: [], pvcs: [] },
          };
        }
        if (stale()) return;
        loaded.push(detail);
        setProjects([...loaded]);
      }
      setProjects(loaded);
    } catch {
      if (!stale()) setError("La liste des projets n’a pas pu être chargée. Le control plane est peut-être arrêté.");
    } finally {
      if (!stale()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    return () => {
      run.current += 1;
    };
  }, [load]);

  const summary = names ? summarizeProjects(projects, names.length) : null;
  const waiting = (names ?? []).slice(projects.length);

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <h1 className="text-[28px] font-semibold leading-tight" aria-live="polite">
          {error ? "Projets indisponibles" : (summary?.title ?? "Chargement…")}
        </h1>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border)] px-4 text-sm font-medium transition-colors hover:bg-[var(--color-surface-hover)] disabled:cursor-default disabled:opacity-60"
          >
            <RefreshCw aria-hidden="true" size={16} className={loading ? "motion-safe:animate-spin" : ""} />
            Actualiser
          </button>
          <Link
            href="/projects/new"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-text-inverse)] transition-colors hover:bg-[var(--color-primary-hover)]"
          >
            <Plus aria-hidden="true" size={16} />
            Nouveau projet
          </Link>
        </div>
      </div>

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="home-projects" className="min-w-0">
          <h2 id="home-projects" className="pb-3 text-base font-semibold">
            Projets
          </h2>

          {error ? (
            <p role="alert" className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-sm">
              {error}
            </p>
          ) : names?.length === 0 ? (
            <p className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-sm text-[var(--color-text-muted)]">
              Créez un premier projet pour déployer une application et ses services.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)] overflow-hidden rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)]">
              {sortByUrgency(projects).map((project) => (
                <ProjectRow key={project.name} project={project} />
              ))}
              {names === null ? (
                <li className="px-5 py-4 text-sm text-[var(--color-text-muted)]">Chargement des projets…</li>
              ) : (
                waiting.map((name) => (
                  <li key={name} className={`px-5 py-4 text-[var(--color-text-muted)] ${rowGrid}`}>
                    <span className="text-[15px]">{name}</span>
                    <span className="text-sm">Vérification…</span>
                  </li>
                ))
              )}
            </ul>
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
            <span className="mt-0.5 line-clamp-2 text-sm text-[var(--color-text-muted)]" title={issue ?? undefined}>
              {issue ?? project.description}
            </span>
          )}
        </span>
        <span className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--color-text-muted)] sm:contents">
          <span className="text-[var(--color-text)]">
            <StatusText tone={STATUS_TONES[project.status] ?? "unknown"}>
              {STATUS_LABELS[project.status] ?? STATUS_LABELS.unknown}
            </StatusText>
          </span>
          <span className="whitespace-nowrap">{count(project.apps?.length ?? 0, "app")}</span>
          <span className="whitespace-nowrap">{count(services, "service")}</span>
        </span>
      </Link>
    </li>
  );
}
