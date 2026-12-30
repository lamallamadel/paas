"use client";

import Link from "next/link";
import type { AppInfo } from "@/lib/types";
import { appHealth, readableWarning } from "@/lib/project-health";
import { StatusBadge } from "./status-badge";

export function AppCard({
  app,
  pinned = false,
  onTogglePin,
  href,
}: {
  app: AppInfo;
  pinned?: boolean;
  onTogglePin?: () => void;
  href?: string;
}) {
  const primaryDeployment = app.live.deployments[0];
  const readyText = primaryDeployment
    ? `${primaryDeployment.readyReplicas}/${primaryDeployment.replicas} prêtes`
    : "Pas d’instance";

  return (
    <Link
      href={href ?? "/projects"}
      className="block rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:bg-[var(--color-surface-hover)] hover:border-[var(--color-accent)]/40 transition-all"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold truncate">{app.name}</h3>
            <StatusBadge status={appHealth(app).state} />
            {pinned && (
              <span className="rounded-full bg-[var(--color-accent)]/15 px-2 py-0.5 text-xs text-[var(--color-accent)]">
                Épinglée
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[var(--color-text-muted)] truncate font-mono">
            {app.image}
          </p>
          {app.warnings.length > 0 && (
            <p className="mt-2 text-xs text-amber-300">
              {readableWarning(app.warnings[0])}
            </p>
          )}
        </div>
        <div className="text-right text-sm text-[var(--color-text-muted)] shrink-0">
          {onTogglePin && (
            <button
              type="button"
              onClick={(event) => {
                event.preventDefault();
                onTogglePin();
              }}
              className="mb-2 rounded-lg border border-[var(--color-border)] px-2 py-1 text-xs hover:bg-[var(--color-surface-hover)]"
            >
              {pinned ? "Détacher" : "Épingler"}
            </button>
          )}
          <div className="text-sm font-medium text-[var(--color-text)]">{readyText}</div>
          <div className="mt-0.5 text-[11px] uppercase tracking-[0.14em] text-[var(--color-text-faint)]">{app.namespace}</div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
        {app.ingress?.host && (
          <span className="truncate rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5">{app.ingress.host}</span>
        )}
        {app.port && (
          <span className="shrink-0 rounded-full border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5">:{app.port}</span>
        )}
        {app.profile !== "default" && (
          <span className="px-1.5 py-0.5 rounded bg-[var(--color-accent)]/15 text-[var(--color-accent)] border border-[var(--color-accent)]/30">
            {app.profile}
          </span>
        )}
      </div>
    </Link>
  );
}
