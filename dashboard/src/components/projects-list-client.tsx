"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { ProjectCard } from "@/components/project-card";
import { LoadingPanel, ErrorPanel, EmptyState } from "@/components/ui-state";
import { apiGet } from "@/lib/ui-api";
import type { ProjectInfo, ProjectListPayload } from "@/lib/types";
import { Plus, FolderKanban } from "lucide-react";

export function ProjectsListClient({ readOnly }: { readOnly: boolean }) {
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const projectList = await apiGet<ProjectListPayload>("/api/projects");
      const projectRefs = Array.isArray(projectList?.items) ? projectList.items : [];
      
      const projectDetails = await Promise.all(
        projectRefs.map(async (item) => {
          const name = item.projectName || item.name;
          try {
            return await apiGet<ProjectInfo>(`/api/projects/${name}`);
          } catch (err) {
            console.error(`Failed to fetch project ${name}:`, err);
            return null;
          }
        })
      );

      setProjects(
        projectDetails
          .filter((p): p is ProjectInfo => p !== null)
          .sort((a, b) => a.name.localeCompare(b.name))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load projects");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  if (loading) return <LoadingPanel message="Loading project contracts..." />;
  if (error) return <ErrorPanel message={error} onRetry={fetchData} />;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Projects</h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {projects.length} project{projects.length !== 1 ? "s" : ""} defined
          </p>
        </div>
        {!readOnly && (
          <Link
            href="/projects/new"
            className="flex items-center gap-2 bg-[var(--color-accent)] text-white px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition-opacity shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Create Project
          </Link>
        )}
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-10 w-10 text-[var(--color-text-muted)] opacity-50" />}
          title="No projects found"
          message="Create a .project.yaml contract in the contracts directory to begin managing your infrastructure."
          action={
            !readOnly && (
              <Link
                href="/projects/new"
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium hover:bg-[var(--color-surface-hover)] transition-colors"
              >
                Create your first project
              </Link>
            )
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <ProjectCard key={project.name} project={project} />
          ))}
        </div>
      )}
    </div>
  );
}
