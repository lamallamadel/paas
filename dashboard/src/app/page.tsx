import { listContracts } from "@/lib/contracts";
import Link from "next/link";
import { AppCard } from "@/components/app-card";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const apps = listContracts();

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Applications</h1>
          <p className="text-sm text-[var(--color-text-muted)] mt-1">
            {apps.length} app{apps.length !== 1 ? "s" : ""} deployed on the platform
          </p>
        </div>
        <Link
          href="/apps/new"
          className="px-4 py-2 text-sm rounded-lg bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] transition-colors font-medium"
        >
          + Create App
        </Link>
      </div>

      {apps.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
          <p className="text-[var(--color-text-muted)]">
            No applications found. Create one with{" "}
            <code className="text-sm bg-[var(--color-bg)] px-2 py-0.5 rounded">
              paas create &lt;app-name&gt;
            </code>
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {apps.map((app) => (
            <AppCard key={app.name} app={app} />
          ))}
        </div>
      )}
    </div>
  );
}
