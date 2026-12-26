"use client";

import { useState } from "react";
import Link from "next/link";
import { appState, serviceState } from "@/lib/project-health";
import type { ProjectInfo, TopologyData } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { SERVICE_MODES, SERVICES } from "./detail";
import { panel } from "./project-list";
import { HealthText } from "./status-text";
import { ErrorPanel, LoadingPanel } from "./ui-state";

const ROW = 104;
const NODE = 88;

const serviceLabel = (name: string) => SERVICES[name]?.label ?? name;

/** Apps of a project on the left, linked to the services they use on the right. */
export function TopologyGraph({ projectName }: { projectName: string }) {
  const { data, error, reload } = usePolled<TopologyData>(
    `/api/projects/${projectName}/topology`,
    "La topologie n’a pas pu être chargée.",
    30_000
  );
  // The topology only knows pod phases. The project gives the same states as the other pages.
  const { data: project } = usePolled<ProjectInfo>(`/api/projects/${projectName}`, "");
  const [active, setActive] = useState<string | null>(null);

  if (!data) return error ? <ErrorPanel message={error} onRetry={reload} /> : <LoadingPanel />;

  const apps = data.nodes.filter((node) => node.type === "app");
  const services = data.nodes.filter((node) => node.type === "service");
  const links = data.edges.flatMap((edge) => {
    const from = apps.findIndex((node) => node.id === edge.from);
    const to = services.findIndex((node) => node.id === edge.to);
    return edge.type === "attached-service" && from >= 0 && to >= 0 ? [{ ...edge, fromRow: from, toRow: to }] : [];
  });
  const linked = (id: string) => active === id || links.some((l) => (l.from === id && l.to === active) || (l.to === id && l.from === active));
  const dim = (id: string) => (active && !linked(id) ? "opacity-50" : "");
  const watch = (id: string) => ({
    onMouseEnter: () => setActive(id),
    onMouseLeave: () => setActive(null),
    onFocus: () => setActive(id),
    onBlur: () => setActive(null),
  });
  const node = `flex flex-col justify-center gap-0.5 px-5 py-3 text-sm transition-[opacity,background-color] hover:bg-[var(--color-surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] ${panel}`;
  const height = Math.max(apps.length, services.length) * ROW;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight">Topologie</h1>
        <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">Les services utilisés par chaque application.</p>
      </div>

      {data.nodes.length === 0 ? (
        <p className={`px-5 py-4 text-sm text-[var(--color-text-muted)] ${panel}`}>
          Ce projet n’a encore ni application ni service.
        </p>
      ) : (
        <div className="grid gap-8 md:grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,5fr)] md:gap-0">
          <section aria-label="Applications">
            <h2 className="pb-3 text-base font-semibold">Applications</h2>
            {apps.length === 0 && <p className="text-sm text-[var(--color-text-muted)]">Aucune application.</p>}
            <ul>
              {apps.map((app) => {
                const uses = (app.attachedServices ?? []).map(serviceLabel);
                return (
                  <li key={app.id} className="pb-4 md:h-[104px]">
                    <Link
                      href={`/projects/${projectName}/apps/${app.id}`}
                      className={`${node} min-h-[88px] md:h-[88px] ${dim(app.id)}`}
                      {...watch(app.id)}
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="truncate text-[15px] font-medium">{app.id}</span>
                        {project && <HealthText state={appState(project, app.id).state} />}
                      </span>
                      <span className="truncate text-[var(--color-text-muted)]">
                        {uses.length > 0 ? `Utilise ${uses.join(", ")}` : "Aucun service rattaché"}
                      </span>
                      {(app.dependsOn ?? []).length > 0 && (
                        <span className="truncate text-[var(--color-text-muted)]">
                          Dépend de {app.dependsOn!.map((name) => serviceLabel(name)).join(", ")}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          <svg
            aria-hidden="true"
            viewBox={`0 0 100 ${height || 1}`}
            preserveAspectRatio="none"
            style={{ height }}
            className="mt-9 hidden w-full md:block"
          >
            {links.map((link) => {
              const y1 = link.fromRow * ROW + NODE / 2;
              const y2 = link.toRow * ROW + NODE / 2;
              const on = !active || link.from === active || link.to === active;
              return (
                <path
                  key={`${link.from}-${link.to}`}
                  d={`M 0 ${y1} C 50 ${y1}, 50 ${y2}, 100 ${y2}`}
                  fill="none"
                  stroke={active && on ? "var(--color-primary)" : "var(--color-text-muted)"}
                  strokeWidth={active && on ? 2 : 1.5}
                  opacity={on ? 1 : 0.25}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </svg>

          <section aria-label="Services">
            <h2 className="pb-3 text-base font-semibold">Services</h2>
            {services.length === 0 && <p className="text-sm text-[var(--color-text-muted)]">Aucun service.</p>}
            <ul>
              {services.map((service) => {
                const state = project && serviceState(project, service.id);
                return (
                  <li key={service.id} className="pb-4 md:h-[104px]">
                    <Link
                      href={`/projects/${projectName}/services/${service.id}`}
                      className={`${node} min-h-[88px] md:h-[88px] ${dim(service.id)}`}
                      {...watch(service.id)}
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="truncate text-[15px] font-medium">{serviceLabel(service.id)}</span>
                        {state && <HealthText state={state} />}
                      </span>
                      <span className="text-[var(--color-text-muted)]">
                        {SERVICE_MODES[service.mode ?? ""] ?? service.mode}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
