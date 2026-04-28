import { notFound } from "next/navigation";
import { AppCard } from "@/components/app-card";
import { isReadOnlyMode } from "@/lib/runtime-config";
import Link from "next/link";
import type { AppInfo } from "@/lib/types";
import {
  getAppInfoViaControlPlane,
  getProjectInfoViaControlPlane,
} from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

export default async function ProjectAppsPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const project = await getProjectInfoViaControlPlane(name);

  if (!project) {
    notFound();
  }

  const apps: AppInfo[] = [];
  for (const appName of project.apps ?? []) {
    const app = await getAppInfoViaControlPlane(appName).catch(() => null);
    if (app) apps.push(app);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          Apps in {project.displayName || project.name} ({apps.length})
        </h2>
        {!isReadOnlyMode && (
          <Link
            href={`/projects/${name}/apps/new`}
            className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90 transition-opacity"
          >
            Create App
          </Link>
        )}
      </div>

      {apps.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-8 text-center text-[var(--color-text-muted)]">
          No apps in this project.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {apps.map((app) => (
            <AppCard key={app.name} app={app} href={`/projects/${name}/apps/${app.name}`} />
          ))}
        </div>
      )}
    </div>
  );
}
