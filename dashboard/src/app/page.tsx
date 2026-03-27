import Link from "next/link";
import { listApps } from "@/lib/paas-cli";
import { isReadOnlyMode } from "@/lib/runtime-config";
import { HealthStrip } from "@/components/health-strip";
import { AttentionList } from "@/components/attention-list";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const apps = listApps();
  const readOnly = isReadOnlyMode;

  const riskSignals = apps.filter((app) => app.warnings.length > 0).length;
  const errorApps = apps.filter((app) => app.status === "error").length;
  const runningApps = apps.filter((app) => app.status === "running").length;

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <h1 className="text-2xl font-bold">Command Center</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Platform overview at a glance
        </p>

        <div className="mt-4">
          <HealthStrip />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
          <Metric label="Total Apps" value={apps.length} />
          <Metric label="Running" value={runningApps} />
          <Metric label="Errors" value={errorApps} />
          <Metric label="Warnings" value={riskSignals} />
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Needs Attention</h2>
        <AttentionList apps={apps} />
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Quick Links</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <QuickLink href="/apps" label="All Applications" description={`${apps.length} apps deployed`} />
          <QuickLink href="/infrastructure" label="Infrastructure" description="Health & modules" />
          {!readOnly && (
            <QuickLink href="/apps/new" label="Create App" description="Deploy a new application" />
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

function QuickLink({ href, label, description }: { href: string; label: string; description: string }) {
  return (
    <Link
      href={href}
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:bg-[var(--color-surface-hover)] transition-colors"
    >
      <div className="font-medium text-sm">{label}</div>
      <div className="mt-1 text-xs text-[var(--color-text-muted)]">{description}</div>
    </Link>
  );
}
