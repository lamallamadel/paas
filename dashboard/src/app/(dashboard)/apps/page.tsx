import Link from "next/link";
import { listApps } from "@/lib/paas-cli";
import { AppsList } from "@/components/apps-list";
import { isReadOnlyMode } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export default function AppsPage() {
  const apps = listApps();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Applications</h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {apps.length} app{apps.length !== 1 ? "s" : ""} deployed
          </p>
        </div>
        {!isReadOnlyMode && (
          <Link
            href="/apps/new"
            className="bg-[var(--color-accent)] text-white px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
          >
            + Create App
          </Link>
        )}
      </div>

      <AppsList initialApps={apps} />
    </div>
  );
}
