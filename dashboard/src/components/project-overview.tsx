"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ProjectInfo } from "@/lib/types";
import { StatusBadge } from "./status-badge";

export function ProjectOverview({
  initialProject,
  readOnly,
}: {
  initialProject: ProjectInfo;
  readOnly: boolean;
}) {
  const [project, setProject] = useState(initialProject);

  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/projects/${project.name}`, {
          cache: "no-store",
        });
        if (response.ok) {
          setProject(await response.json());
        }
      } catch {
        // ignore refresh errors
      }
    }, 10_000);
    return () => clearInterval(timer);
  }, [project.name]);

  const serviceEntries = Object.entries(project.services || {}).filter(
    ([, mode]) => mode !== "none"
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">
              {project.displayName || project.name}
            </h1>
            <StatusBadge status={project.status} />
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {project.namespace} &middot; {project.scope}
          </p>
        </div>
        {!readOnly && (
          <div className="flex gap-2">
            <button
              onClick={async () => {
                await fetch(`/api/projects/${project.name}/deploy`, {
                  method: "POST",
                });
              }}
              className="px-3 py-1.5 text-sm rounded-lg bg-[var(--color-accent)] text-white hover:opacity-90 transition-opacity"
            >
              Deploy
            </button>
          </div>
        )}
      </div>

      {/* Warnings */}
      {project.warnings?.map((w) => (
        <div
          key={w}
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
        >
          {w}
        </div>
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        {/* Identity */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <h2 className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] mb-3">
            Identity
          </h2>
          <dl className="space-y-2 text-sm">
            <Row label="Name" value={project.name} />
            <Row label="Namespace" value={project.namespace} />
            <Row label="Scope" value={project.scope} />
            <Row label="Contract" value={project.contract} mono />
          </dl>
        </div>

        {/* Quotas */}
        {project.quotas && (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <h2 className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] mb-3">
              Quotas
            </h2>
            <dl className="space-y-2 text-sm">
              {Object.entries(project.quotas).map(([key, val]) => (
                <Row key={key} label={key} value={val} />
              ))}
            </dl>
          </div>
        )}

        {/* Apps */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <h2 className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] mb-3">
            Apps ({project.apps?.length ?? 0})
          </h2>
          <div className="space-y-2">
            {project.apps?.map((appName) => (
              <Link
                key={appName}
                href={`/apps/${appName}`}
                className="block rounded border border-[var(--color-border)] px-3 py-2 text-sm hover:bg-[var(--color-surface-hover)] transition-colors"
              >
                {appName}
              </Link>
            ))}
            {(!project.apps || project.apps.length === 0) && (
              <p className="text-sm text-[var(--color-text-muted)]">
                No apps in this project.
              </p>
            )}
          </div>
        </div>

        {/* Services */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <h2 className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] mb-3">
            Services
          </h2>
          {serviceEntries.length > 0 ? (
            <div className="space-y-2">
              {serviceEntries.map(([svc, mode]) => (
                <div
                  key={svc}
                  className="flex justify-between items-center rounded border border-[var(--color-border)] px-3 py-2 text-sm"
                >
                  <span className="font-medium capitalize">{svc}</span>
                  <span className="px-2 py-0.5 rounded text-xs bg-[var(--color-accent)]/10 text-[var(--color-accent)] border border-[var(--color-accent)]/30">
                    {mode}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">
              No managed services configured.
            </p>
          )}
        </div>

        {/* Live Deployments */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <h2 className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] mb-3">
            Deployments ({project.live?.deployments?.length ?? 0})
          </h2>
          {(project.live?.deployments ?? []).map((d) => (
            <div
              key={d.name}
              className="flex justify-between items-center text-sm py-1"
            >
              <span className="font-mono text-xs">{d.name}</span>
              <span className="text-[var(--color-text-muted)]">
                {d.readyReplicas}/{d.replicas} ready
              </span>
            </div>
          ))}
        </div>

        {/* Live Pods */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <h2 className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] mb-3">
            Pods ({project.live?.pods?.length ?? 0})
          </h2>
          {(project.live?.pods ?? []).map((p) => (
            <div
              key={p.name}
              className="flex justify-between items-center text-sm py-1"
            >
              <span className="font-mono text-xs truncate">{p.name}</span>
              <span className="text-[var(--color-text-muted)] shrink-0 ml-2">
                {p.phase} ({p.readyContainers}/{p.totalContainers})
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-[var(--color-text-muted)]">{label}</dt>
      <dd className={`text-right truncate ${mono ? "font-mono text-xs" : ""}`}>
        {value}
      </dd>
    </div>
  );
}
