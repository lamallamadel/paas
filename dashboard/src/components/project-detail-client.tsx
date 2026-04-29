"use client";

import React, { useEffect, useState, useCallback } from "react";
import type { ProjectInfo } from "@/lib/types";
import { ProjectOverview } from "./project-overview";
import { LoadingPanel, ErrorPanel } from "./ui-state";
import { apiGet } from "@/lib/ui-api";

export function ProjectDetailClient({ 
  name, 
  readOnly = false 
}: { 
  name: string; 
  readOnly?: boolean;
}) {
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchProject = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGet<ProjectInfo>(`/api/projects/${name}`);
      setProject(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load project details");
    } finally {
      setLoading(false);
    }
  }, [name]);

  useEffect(() => {
    fetchProject();
  }, [fetchProject]);

  if (loading) return <LoadingPanel message={`Fetching ${name} project info...`} />;
  if (error) return <ErrorPanel message={error} onRetry={fetchProject} />;
  if (!project) return null;

  return <ProjectOverview initialProject={project} readOnly={readOnly} />;
}
