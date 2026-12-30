"use client";

import type { ProjectInfo } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { ProjectOverview } from "./project-overview";
import { ErrorPanel, LoadingPanel } from "./ui-state";

export function ProjectDetailClient({ name }: { name: string }) {
  const { data, error, reload } = usePolled<ProjectInfo>(`/api/projects/${name}`, "Le projet n’a pas pu être chargé.");

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel message={`Lecture du projet ${name}…`} />;
  return <ProjectOverview project={data} stale={Boolean(error)} onChanged={reload} />;
}
