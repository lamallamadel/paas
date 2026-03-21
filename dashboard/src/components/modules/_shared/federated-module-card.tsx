"use client";

export function FederatedModuleCard({
  title,
  status,
  summary,
  children,
}: {
  title: string;
  status?: "ok" | "warn" | "error";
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
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        <span className="text-xs opacity-70">{status ?? "unknown"}</span>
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
