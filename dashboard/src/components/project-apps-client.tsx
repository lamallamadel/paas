"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import type { ProjectInfo } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { primaryButton } from "./detail";
import { panel } from "./project-list";
import { AppRows } from "./project-resources";
import { ErrorPanel, LoadingPanel } from "./ui-state";

export function ProjectAppsClient({ name }: { name: string }) {
  const { data: project, error, reload } = usePolled<ProjectInfo>(
    `/api/projects/${name}`,
    "Les applications n’ont pas pu être chargées."
  );

  if (!project) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-semibold leading-tight">Applications</h1>
        <Link href={`/projects/${name}/apps/new`} className={primaryButton}>
          <Plus aria-hidden="true" size={16} />
          Nouvelle application
        </Link>
      </div>
      {(project.apps ?? []).length === 0 ? (
        <p className={`p-6 text-sm text-[var(--color-text-muted)] ${panel}`}>
          Ajoutez une première application à partir d’un dépôt ou d’une image.
        </p>
      ) : (
        <ul className={`divide-y divide-[var(--color-border)] ${panel}`}>
          <AppRows project={project} />
        </ul>
      )}
    </div>
  );
}
