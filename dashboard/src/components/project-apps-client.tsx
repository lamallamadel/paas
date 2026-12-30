"use client";

import { useCallback } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Plus } from "lucide-react";
import { AppsList } from "@/components/apps-list";
import { canPerformAction } from "@/lib/permissions";
import { apiGet } from "@/lib/ui-api";
import type { ProjectInfo, AppInfo } from "@/lib/types";
import { primaryButton } from "./detail";

export function ProjectAppsClient({ name }: { name: string }) {
  const { data: session } = useSession();
  const canCreate = canPerformAction("create", session?.roles);

  const loadProjectApps = useCallback(async () => {
    const project = await apiGet<ProjectInfo>(`/api/projects/${name}`, { cache: "no-store" });
    return Promise.all(
      (project.apps ?? []).map((app) =>
        apiGet<AppInfo>(`/api/apps/${app}`, { cache: "no-store" }).catch(
          () =>
            // Not knowing the state of an app does not mean that it is down.
            ({
              name: app,
              namespace: project.namespace,
              image: "",
              status: "unknown",
              warnings: ["Les détails de cette application n’ont pas pu être lus."],
              url: null,
              profile: "default",
              contract: "",
              live: { deployments: [], pods: [], services: [], ingresses: [], pvcs: [] },
            }) as unknown as AppInfo
        )
      )
    );
  }, [name]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Applications</h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Les applications de ce projet et leur état en direct.
          </p>
        </div>

        {canCreate && (
          <Link
            href={`/projects/${name}/apps/new`}
            className={primaryButton}
          >
            <Plus className="h-4 w-4" />
            Nouvelle application
          </Link>
        )}
      </div>

      <AppsList
        loadApps={loadProjectApps}
        createHref={canCreate ? `/projects/${name}/apps/new` : null}
        getAppHref={(app) => `/projects/${name}/apps/${app.name}`}
        emptyTitle="Aucune application"
        emptyMessage="Ajoutez une première application à partir d’un dépôt ou d’une image."
        loadingMessage="Lecture des applications…"
        pinStorageKey={`dashboard-pins-${name}`}
        showCreateAction={canCreate}
      />
    </div>
  );
}
