"use client";

import type { AppInfo } from "@/lib/types";
import { StatusBadge } from "./status-badge";

export function AppCard({ app }: { app: AppInfo }) {
  return (
    <a
      href={`/apps/${app.name}`}
      className="block rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:bg-[var(--color-surface-hover)] hover:border-[var(--color-accent)]/40 transition-all"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold truncate">{app.name}</h3>
            <StatusBadge status="running" />
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-muted)] truncate font-mono">
            {app.image}
          </p>
        </div>
        <div className="text-right text-sm text-[var(--color-text-muted)] shrink-0">
          <div>{app.replicas ?? 1} replica{(app.replicas ?? 1) > 1 ? "s" : ""}</div>
          <div className="text-xs mt-0.5">{app.namespace}</div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3 text-xs text-[var(--color-text-muted)]">
        {app.ingress?.host && (
          <span className="truncate">{app.ingress.host}</span>
        )}
        {app.port && (
          <span className="shrink-0">:{app.port}</span>
        )}
        {app.profile !== "default" && (
          <span className="px-1.5 py-0.5 rounded bg-[var(--color-accent)]/15 text-[var(--color-accent)] border border-[var(--color-accent)]/30">
            {app.profile}
          </span>
        )}
      </div>
    </a>
  );
}
