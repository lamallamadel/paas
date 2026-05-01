import Link from "next/link";
import type { AppInfo } from "@/lib/types";
import { StatusBadge } from "./status-badge";

export function AttentionList({
  apps,
  projectName,
}: {
  apps: AppInfo[];
  projectName?: string;
}) {
  const needsAttention = apps
    .filter((app) => app.status === "error" || app.status === "pending" || app.warnings.length > 0)
    .slice(0, 5);

  if (needsAttention.length === 0) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-300 shadow-[var(--shadow-sm)]">
        All apps healthy — no issues detected.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {needsAttention.map((app) => (
        <Link
          key={app.name}
          href={projectName ? `/projects/${projectName}/apps/${app.name}` : "/projects"}
          className="flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 shadow-[var(--shadow-sm)] hover:bg-[var(--color-surface-hover)] transition-colors"
        >
          <div className="min-w-0 flex items-center gap-3">
            <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
              app.status === "error"
                ? "bg-red-400"
                : app.status === "pending" || app.warnings.length > 0
                  ? "bg-amber-300"
                  : "bg-emerald-300"
            }`} />
            <div className="min-w-0">
              <div className="text-sm font-semibold">{app.name}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                {app.warnings.length > 0 && (
                  <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                    {app.warnings.length} warning{app.warnings.length > 1 ? "s" : ""}
                  </span>
                )}
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--color-text-faint)]">
                  {app.namespace}
                </span>
              </div>
            </div>
          </div>
          <StatusBadge status={app.status} />
        </Link>
      ))}
    </div>
  );
}
