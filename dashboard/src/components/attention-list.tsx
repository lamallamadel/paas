import Link from "next/link";
import type { AppInfo } from "@/lib/types";
import { StatusBadge } from "./status-badge";

export function AttentionList({ apps }: { apps: AppInfo[] }) {
  const needsAttention = apps
    .filter((app) => app.status === "error" || app.status === "pending" || app.warnings.length > 0)
    .slice(0, 5);

  if (needsAttention.length === 0) {
    return (
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-400">
        All apps healthy — no issues detected.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {needsAttention.map((app) => (
        <Link
          key={app.name}
          href={`/apps/${app.name}`}
          className="flex items-center justify-between rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 hover:bg-[var(--color-surface-hover)] transition-colors"
        >
          <div className="flex items-center gap-3">
            <span className="font-medium text-sm">{app.name}</span>
            {app.warnings.length > 0 && (
              <span className="text-xs text-amber-300">
                {app.warnings.length} warning{app.warnings.length > 1 ? "s" : ""}
              </span>
            )}
          </div>
          <StatusBadge status={app.status} />
        </Link>
      ))}
    </div>
  );
}
