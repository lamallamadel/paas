"use client";

export function StatusBadge({ status }: { status: "running" | "error" | "unknown" }) {
  const styles = {
    running: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    error: "bg-red-500/15 text-red-400 border-red-500/30",
    unknown: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
  };

  const labels = {
    running: "Running",
    error: "Error",
    unknown: "Unknown",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border ${styles[status]}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {labels[status]}
    </span>
  );
}
