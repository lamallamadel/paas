import Link from "next/link";
import { listApps } from "@/lib/paas-cli";
import { AppsList } from "@/components/apps-list";
import { isReadOnlyMode } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const apps = listApps();
  const readOnly = isReadOnlyMode;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Applications</h1>
          <p className="text-sm text-[var(--color-text-muted)] mt-1">
            {apps.length} app{apps.length !== 1 ? "s" : ""} known by the dashboard
          </p>
        </div>
        {!readOnly && (
          <Link
            href="/apps/new"
            className="px-4 py-2 text-sm rounded-lg bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] transition-colors font-medium"
          >
            + Create App
          </Link>
        )}
      </div>
      {readOnly && (
        <div className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Dashboard is running in read-only mode. Create, deploy, restart and delete flows are disabled.
        </div>
      )}
      <AppsList initialApps={apps} />
    </div>
  );
}
