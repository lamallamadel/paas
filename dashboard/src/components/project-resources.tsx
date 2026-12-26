import Link from "next/link";
import { appState, serviceState } from "@/lib/project-health";
import type { ProjectInfo } from "@/lib/types";
import { Replicas, rowLink, SERVICE_MODES, SERVICES } from "./detail";
import { HealthText } from "./status-text";

export function activeServices(project: ProjectInfo): string[] {
  return Object.entries(project.services ?? {})
    .filter(([, mode]) => mode !== "none")
    .map(([name]) => name);
}

export function AppRows({ project }: { project: ProjectInfo }) {
  return (project.apps ?? []).map((name) => {
    const app = appState(project, name);
    return (
      <li key={name}>
        <Link href={`/projects/${project.name}/apps/${name}`} className={rowLink}>
          <span className="min-w-0 truncate text-[15px] font-medium">{name}</span>
          <span className="flex shrink-0 items-center gap-4">
            {app.replicas && <Replicas value={app.replicas} />}
            <span className="w-28">
              <HealthText state={app.state} />
            </span>
          </span>
        </Link>
      </li>
    );
  });
}

export function ServiceRows({ project }: { project: ProjectInfo }) {
  return activeServices(project).map((name) => {
    const state = serviceState(project, name);
    const mode = project.services[name];
    return (
      <li key={name}>
        <Link href={`/projects/${project.name}/services/${name}`} className={rowLink}>
          <span className="min-w-0">
            <span className="block text-[15px] font-medium">{SERVICES[name]?.label ?? name}</span>
            <span className="block text-[var(--color-text-muted)]">{SERVICES[name]?.description}</span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-x-4 gap-y-1 sm:flex-row sm:items-center">
            <span className="text-[var(--color-text-muted)]">{SERVICE_MODES[mode] ?? mode}</span>
            {state && (
              <span className="sm:w-28">
                <HealthText state={state} />
              </span>
            )}
          </span>
        </Link>
      </li>
    );
  });
}
