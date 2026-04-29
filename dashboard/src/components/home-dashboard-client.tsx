"use client";

import React, { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { ProjectCard } from "@/components/project-card";
import { HealthStrip } from "@/components/health-strip";
import { LoadingPanel, ErrorPanel } from "@/components/ui-state";
import { apiGet } from "@/lib/ui-api";
import type { ProjectInfo, AppInfo, ProjectListPayload } from "@/lib/types";

export function HomeDashboardClient({ readOnly = false }: { readOnly?: boolean }) {
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [appsError, setAppsError] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setAppsError(false);

    try {
      const projectList = await apiGet<ProjectListPayload>("/api/projects");
      const projectRefs = Array.isArray(projectList?.items) ? projectList.items : [];
      
      const projectDetails: ProjectInfo[] = [];
      setProjects([]);
      // Fetch sequentially to prevent overwhelming the control plane with parallel kubectl commands
      for (const item of projectRefs) {
        const name = item.projectName || item.name;
        if (!name) continue;
        try {
          const detail = await apiGet<ProjectInfo>(`/api/projects/${name}`);
          projectDetails.push(detail);
        } catch (err) {
          console.error(`Failed to fetch project ${name}:`, err);
          projectDetails.push({
            name,
            namespace: "unknown",
            scope: item.scope || "project",
            contract: "unknown",
            apps: [],
            services: {},
            warnings: [`Failed to load project details for ${name}`],
            status: "error",
            live: { deployments: [], pods: [], services: [], ingresses: [], pvcs: [] }
          } as ProjectInfo);
        }
        // Update state incrementally
        setProjects([...projectDetails]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load projects list");
      setLoading(false);
      return;
    }

    try {
      const allApps = await apiGet<AppInfo[]>("/api/apps");
      setApps(allApps || []);
    } catch (err) {
      console.error("Failed to fetch apps:", err);
      setAppsError(true);
      setApps([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const sortedProjects = useMemo(() => {
    return [...projects].sort((a, b) => {
      const priority = (p: ProjectInfo) =>
        p.status === "error" ? 0 :
        p.status === "pending" ? 1 :
        p.status === "running" ? 2 :
        3;

      const pDiff = priority(a) - priority(b);
      if (pDiff !== 0) return pDiff;
      return a.name.localeCompare(b.name);
    });
  }, [projects]);

  const totalApps = projects.reduce((s, p) => s + (p.apps?.length ?? 0), 0);
  const totalServices = projects.reduce(
    (s, p) =>
      s +
      Object.values(p.services || {}).filter((m) => m !== "none").length,
    0
  );
  const errorApps = apps.filter((a) => a.status === "error").length;
  const runningApps = apps.filter((a) => a.status === "running").length;

  if (loading) return <LoadingPanel message="Syncing platform state..." />;
  if (error) return <ErrorPanel message={error} onRetry={fetchData} />;

  const needsAttention = projects.filter((p) => p.status !== "running");

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      {appsError && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300 mb-6">
          Warning: Application metrics are currently unavailable. The control plane might be unreachable.
        </div>
      )}
      <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-6 shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-1">
          <div className="text-ui-section">
            Control plane
          </div>
          <h1 className="text-3xl font-semibold tracking-tight">Platform Overview</h1>
          <p className="max-w-2xl text-sm text-[var(--color-text-muted)]">
            Federated control plane at a glance across projects, runtime health and priority signals.
          </p>
        </div>

        <div className="mt-4">
          <HealthStrip />
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric label="Projects" value={projects.length} />
          <Metric label="Total Apps" value={appsError ? 0 : totalApps} tone={appsError ? "error" : "default"} />
          <Metric label="Running" value={appsError ? 0 : runningApps} tone={appsError ? "error" : "success"} />
          <Metric label="Services" value={totalServices} tone="accent" />
          <Metric label="Errors" value={appsError ? 0 : errorApps} tone={appsError ? "error" : (errorApps > 0 ? "error" : "default")} />
        </div>
      </section>

      {needsAttention.length > 0 && (
        <section className="rounded-2xl border border-amber-500/20 bg-[var(--color-warning-highlight)]/35 p-5">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.18em] text-amber-300/80">
                Priority queue
              </div>
              <h2 className="mt-1 text-lg font-semibold text-amber-300">Needs attention</h2>
              <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                Projects below are not fully healthy and should be reviewed first.
              </p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {needsAttention.map((project) => (
              <ProjectCard key={project.name} project={project} />
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Projects</h2>
          <Link
            href="/projects"
            className="text-sm text-[var(--color-accent)] hover:underline"
          >
            View all
          </Link>
        </div>
        {projects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
             <div className="text-[var(--color-text-muted)] mb-2">No projects discovered.</div>
             <div className="text-xs text-[var(--color-text-muted)] opacity-70">
                Create a <code className="font-mono bg-[var(--color-surface-2)] px-1 rounded">.project.yaml</code> contract to begin.
             </div>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {sortedProjects.map((project) => (
              <ProjectCard key={project.name} project={project} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Quick Links</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <QuickLink
            href="/projects"
            label="All Projects"
            description={`${projects.length} projects defined`}
          />
          <QuickLink
            href="/infrastructure"
            label="Infrastructure"
            description="Health & modules"
          />
          {!readOnly && (
            <QuickLink
              href="/projects/new"
              label="Create Project"
              description="Define a new project contract"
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
