import Link from "next/link";
import { AppsList } from "@/components/apps-list";
import { isReadOnlyMode } from "@/lib/runtime-config";
import { Plus } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AppsPage() {
  const readOnly = isReadOnlyMode;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Applications</h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Explore and manage all deployed application contracts.
          </p>
        </div>
        {!readOnly && (
          <Link
            href="/apps/new"
            className="flex items-center gap-2 bg-[var(--color-accent)] text-white px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition-opacity shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Create App
          </Link>
        )}
      </div>

      <AppsList />
    </div>
  );
}
