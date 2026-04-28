import Link from "next/link";
import { ProjectCard } from "@/components/project-card";
import { isReadOnlyMode } from "@/lib/runtime-config";
import type { ProjectInfo } from "@/lib/types";
import {
  getProjectInfoViaControlPlane,
  listProjectsViaControlPlane,
} from "@/lib/control-plane-client";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const projectList = await listProjectsViaControlPlane().catch((error) => {
    console.error("PROJECTS_PAGE_LIST_PROJECTS_ERROR", error);
    return null;
  });
  const projectRefs = Array.isArray(projectList?.items) ? projectList.items : [];

  const projects = (
    await Promise.all(
      projectRefs.map(async (item) => {
        const name = item.projectName || item.name;
        if (!name) return null;
        return getProjectInfoViaControlPlane(name).catch((error) => {
          console.error("PROJECTS_PAGE_GET_PROJECT_ERROR", name, error);
          return null;
        });
      })
    )
  )
    .filter((p): p is ProjectInfo => Boolean(p && typeof p.name === "string"))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Projects</h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {projects.length} project{projects.length !== 1 ? "s" : ""} defined
          </p>
        </div>
        {!isReadOnlyMode && (
          <Link
            href="/projects/new"
            className="bg-[var(--color-accent)] text-white px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
          >
            + Create Project
          </Link>
        )}
      </div>

      {projects.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center">
          <p className="text-[var(--color-text-muted)]">
            No project contracts found.
          </p>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">
            Create a <code>.project.yaml</code> contract to get started.
          </p>
        </div>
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
