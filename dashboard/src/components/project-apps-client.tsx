"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { AppCard } from "@/components/app-card";
import { LoadingPanel, ErrorPanel, EmptyState } from "./ui-state";
import { apiGet } from "@/lib/ui-api";
import type { ProjectInfo, AppInfo } from "@/lib/types";
import { Rocket, Plus } from "lucide-react";

export function ProjectAppsClient({ 
  name, 
  readOnly 
}: { 
  name: string; 
  readOnly: boolean;
}) {
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const projectData = await apiGet<ProjectInfo>(`/api/projects/${name}`);
      setProject(projectData);
      
      const appDetails: (AppInfo | null)[] = [];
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
            live: { deployments: [], pods: [], services: [], ingresses: [], pvcs: [] }
          } as AppInfo);
        }
      }

      setApps(appDetails.filter((a): a is AppInfo => a !== null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load project apps");
    } finally {
      setLoading(false);
    }
  }, [name]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  if (loading) return <LoadingPanel message="Loading project apps..." />;
  if (error) return <ErrorPanel message={error} onRetry={fetchData} />;
  if (!project) return null;

  return (
    <div className="space-y-4 animate-in fade-in duration-500">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          Apps in {project.displayName || project.name} ({apps.length})
        </h2>
        {!readOnly && (
          <Link
            href={`/projects/${name}/apps/new`}
            className="flex items-center gap-2 bg-[var(--color-accent)] text-white px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition-opacity shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Create App
          </Link>
        )}
      </div>

      {apps.length === 0 ? (
        <EmptyState
          icon={<Rocket className="h-10 w-10 text-[var(--color-text-muted)] opacity-50" />}
          title="No apps in project"
          message="This project doesn't have any application contracts yet. Connect a repository or deploy an image to get started."
          action={
            !readOnly && (
              <Link
                href={`/projects/${name}/apps/new`}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium hover:bg-[var(--color-surface-hover)] transition-colors"
              >
                Create your first app
              </Link>
            )
          }
        />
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
