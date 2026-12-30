import type { PlatformStatus } from "@/lib/platform";
import { MODULE_STATUS } from "@/components/health-strip";

export function FederatedModuleCard({
  title,
  status,
  summary,
  children,
}: {
  title: string;
  status?: PlatformStatus;
  summary?: string;
  children: React.ReactNode;
}) {
  const color =
    status === "ok"
      ? "border-emerald-500/30"
      : status === "warn"
      ? "border-amber-500/30"
      : status === "error"
      ? "border-red-500/30"
      : "border-[var(--color-border)]";

  return (
    <div className={`rounded-xl border ${color} bg-[var(--color-surface)] p-5`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${status ? MODULE_STATUS[status].dot : "bg-zinc-500 animate-pulse"}`} />
          {status ? MODULE_STATUS[status].label : "Vérification…"}
        </span>
      </div>

      {summary && (
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">
          {summary}
        </p>
      )}

      <div className="mt-4 text-xs space-y-2">
        {children}
      </div>
    </div>
  );
}
