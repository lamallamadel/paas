"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectInfo, ProjectListPayload } from "./types";
import { apiGet } from "./ui-api";

/** Loads the project names, then each project, so that lists fill in progressively. */
export function useProjects() {
  const [names, setNames] = useState<string[] | null>(null);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const run = useRef(0);

  const reload = useCallback(async () => {
    const current = ++run.current;
    const stale = () => current !== run.current;
    setLoading(true);
    setError(null);

    try {
      const list = await apiGet<ProjectListPayload>("/api/projects");
      if (stale()) return;
      const found = (list.items ?? []).map((item) => item.projectName || item.name).filter(Boolean);
      setNames(found);

      const loaded: ProjectInfo[] = [];
      setProjects([]);
      // One at a time: each detail makes the control plane run kubectl.
      for (const name of found) {
        const detail = await apiGet<ProjectInfo>(`/api/projects/${encodeURIComponent(name)}`).catch(() =>
          unavailableProject(name)
        );
        if (stale()) return;
        loaded.push(detail);
        setProjects([...loaded]);
      }
    } catch {
      if (!stale()) setError("La liste des projets n’a pas pu être chargée. Le control plane est peut-être arrêté.");
    } finally {
      if (!stale()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    return () => {
      run.current += 1;
    };
  }, [reload]);

  return { names, projects, error, loading, reload };
}

function unavailableProject(name: string): ProjectInfo {
  return {
    name,
    namespace: "",
    scope: "project",
    contract: "",
    apps: [],
    services: {},
    warnings: ["Impossible de charger ce projet"],
    status: "unknown",
    live: { deployments: [], pods: [], services: [], ingresses: [], pvcs: [] },
  };
}
