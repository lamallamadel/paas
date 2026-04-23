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
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-[var(--shadow-sm)]">
        <h1 className="text-2xl font-bold">Platform Overview</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Federated control plane at a glance
        </p>

        <div className="mt-4">
          <HealthStrip />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-6">
          <Metric label="Projects" value={projects.length} />
          <Metric label="Total Apps" value={totalApps} />
          <Metric label="Running" value={runningApps} />
          <Metric label="Services" value={totalServices} />
          <Metric label="Errors" value={errorApps} />
        </div>
      </section>


      {/* Needs attention */}
      {projects.some((p) => p.status !== "running") && (
        <section>
          <h2 className="text-lg font-semibold mb-3 text-amber-400">
            Needs attention
          </h2>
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

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] p-4 text-center">
      <div className="text-xs text-[var(--color-text-muted)]">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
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
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:bg-[var(--color-surface-hover)] transition-colors shadow-[var(--shadow-sm)]"
    >
      <div className="font-medium text-sm">{label}</div>
      <div className="mt-1 text-xs text-[var(--color-text-muted)]">
        {description}
      </div>
    </Link>
  );
}
