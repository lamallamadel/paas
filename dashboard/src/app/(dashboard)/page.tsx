import Link from "next/link";
import { listProjectContracts } from "@/lib/contracts";
import { getProjectInfo, listApps } from "@/lib/paas-cli";
import { isReadOnlyMode } from "@/lib/runtime-config";
import { ProjectCard } from "@/components/project-card";
import { HealthStrip } from "@/components/health-strip";
import type { ProjectInfo } from "@/lib/types";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const readOnly = isReadOnlyMode;
  const apps = listApps();

  const contracts = listProjectContracts();
  const projects: ProjectInfo[] = contracts
    .map((contract) => {
      try {
        return getProjectInfo(contract.contractPath);
      } catch {
        return null;
      }
    })
    .filter((p): p is ProjectInfo => p !== null)
    .sort((a, b) => a.name.localeCompare(b.name));


  const sortedProjects = [...projects].sort((a, b) => {
    const priority = (p: ProjectInfo) =>
      p.status === "error" ? 0 :
      p.status === "pending" ? 1 :
      p.status === "running" ? 2 :
      3;

    return priority(a) - priority(b);
  });

  const totalApps = projects.reduce((s, p) => s + (p.apps?.length ?? 0), 0);
  const totalServices = projects.reduce(
    (s, p) =>
      s +
      Object.values(p.services || {}).filter((m) => m !== "none").length,
    0
  );
  const errorApps = apps.filter((a) => a.status === "error").length;
  const runningApps = apps.filter((a) => a.status === "running").length;

  return (
    <div className="space-y-8">
      {/* Hero section */}
      <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-6 shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-1">
          <div className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-text-muted)]">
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
          <Metric label="Total Apps" value={totalApps} />
          <Metric label="Running" value={runningApps} tone="success" />
          <Metric label="Services" value={totalServices} tone="accent" />
          <Metric label="Errors" value={errorApps} tone={errorApps > 0 ? "error" : "default"} />
        </div>
      </section>


      {/* Needs attention */}
      {projects.some((p) => p.status !== "running") && (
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
            {projects
              .filter((p) => p.status !== "running")
              .map((project) => (
                <ProjectCard key={project.name} project={project} />
              ))}
          </div>
        </section>
      )}


      {/* Projects grid */}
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
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-8 text-center text-[var(--color-text-muted)]">
            No project contracts found. Create a{" "}
            <code className="font-mono text-xs">.project.yaml</code> to get
            started.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {sortedProjects.map((project) => (
              <ProjectCard key={project.name} project={project} />
            ))}
          </div>
        )}
      </section>

      {/* Quick links */}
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
      <div className="text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--color-text-muted)]">{label}</div>
      <div className="mt-2 text-3xl font-semibold tracking-tight">{value}</div>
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
      className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:bg-[var(--color-surface-hover)] transition-colors shadow-[var(--shadow-sm)]"
    >
      <div className="text-sm font-semibold">{label}</div>
      <div className="mt-1 text-xs leading-5 text-[var(--color-text-muted)]">
        {description}
      </div>
    </Link>
  );
}
