import Link from "next/link";
import { listApps } from "@/lib/paas-cli";
import { AppsList } from "@/components/apps-list";
import { isReadOnlyMode } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const apps = listApps();
  const readOnly = isReadOnlyMode;
  const riskSignals = apps.filter((app) => app.warnings.length > 0).length;
  const exposedApps = apps.filter((app) => Boolean(app.ingress?.host)).length;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-3xl">
            <div className="mb-3 inline-flex rounded-full border border-[var(--color-border)] px-3 py-1 text-xs text-[var(--color-text-muted)]">
              Federal Console / Overview
            </div>
            <h1 className="text-3xl font-semibold tracking-tight">PaaS Operational Reality</h1>
            <p className="mt-3 max-w-2xl text-sm text-[var(--color-text-muted)]">
              Read the platform before acting. This console exposes infrastructure reality,
              federated control context, and governed operator actions from a single shell.
            </p>
          </div>

          {!readOnly && (
            <Link
              href="/apps/new"
              className="rounded-lg bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)] transition-colors"
            >
              + Create App
            </Link>
          )}
        </div>

        <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Known applications" value={String(apps.length)} />
          <MetricCard label="Exposed workloads" value={String(exposedApps)} />
          <MetricCard label="Risk signals" value={String(riskSignals)} />
          <MetricCard
            label="Operator mode"
            value={readOnly ? "readonly" : "governed-write"}
          />
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-3">
        <ContextPanel
          title="Infrastructure Reality"
          body="Workload health, replica readiness, namespace placement, ingress exposure and primary runtime signals."
        />
        <ContextPanel
          title="Federated Control Plane"
          body="Identity, role, read/write mode, action governance and policy-aware execution boundaries."
        />
        <ContextPanel
          title="SaaS Business Management"
          body="Application inventory, tenant-facing exposure, deployment readiness and delivery posture."
        />
      </section>

      {readOnly && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Dashboard is running in read-only mode. Create, deploy, restart and delete flows are disabled.
        </div>
      )}

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">Application inventory</h2>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              {apps.length} app{apps.length !== 1 ? "s" : ""} known by the dashboard
            </p>
          </div>
        </div>
        <AppsList initialApps={apps} />
      </section>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
      <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">{label}</div>
      <div className="mt-2 text-2xl font-semibold">{value}</div>
    </div>
  );
}

function ContextPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
        {title}
      </h3>
      <p className="mt-3 text-sm text-[var(--color-text-muted)]">{body}</p>
    </div>
  );
}
