"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { AppsList } from "@/components/apps-list";
import { apiGet } from "@/lib/ui-api";
import type { ProjectInfo, AppInfo } from "@/lib/types";

export function ProjectAppsClient({
  name,
  readOnly = false,
}: {
  name: string;
  readOnly?: boolean;
}) {
  const [projectTitle, setProjectTitle] = useState(name);

  const loadProjectApps = useCallback(async () => {
    const projectData = await apiGet<ProjectInfo>(`/api/projects/${name}`);
    setProjectTitle(projectData.displayName || projectData.name || name);

    const appDetails: AppInfo[] = [];
    for (const appName of projectData.apps || []) {
      try {
        const detail = await apiGet<AppInfo>(`/api/apps/${appName}`);
        appDetails.push(detail);
      } catch (err) {
        console.error(`Failed to fetch app ${appName}:`, err);
        appDetails.push({
          name: appName,
          namespace: "unknown",
          image: "unknown",
          status: "error",
          warnings: [`Failed to load app details for ${appName}`],
          url: null,
          profile: "default",
          contract: "unknown",
          live: { deployments: [], pods: [], services: [], ingresses: [], pvcs: [] },
        } as AppInfo);
      }
    }

    return appDetails;
  }, [name]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Apps in {projectTitle}</h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Project-scoped application contracts and lifecycle state.
          </p>
        </div>

        {!readOnly && (
          <Link
            href={`/projects/${name}/apps/new`}
            className="flex items-center gap-2 bg-[var(--color-accent)] text-[var(--color-text-inverse)] px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition-opacity shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Create App
          </Link>
        )}
      </div>

      <AppsList
        loadApps={loadProjectApps}
        createHref={readOnly ? null : `/projects/${name}/apps/new`}
        getAppHref={(app) => `/projects/${name}/apps/${app.name}`}
        emptyTitle="No apps in project"
        emptyMessage="This project does not have any application contracts yet. Connect a repository or deploy an image to get started."
        loadingMessage="Loading project apps..."
        pinStorageKey={`dashboard-pins-${name}`}
        showCreateAction={!readOnly}
      />
    </div>
  );
}
