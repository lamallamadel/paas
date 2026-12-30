"use client";

import type { HealthState } from "@/lib/project-health";

export function StatusBadge({ status }: { status: HealthState }) {
  const styles = {
    running: "border-emerald-500/30 bg-emerald-500/12 text-emerald-300 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.08)]",
    pending: "border-amber-500/30 bg-amber-500/12 text-amber-300 shadow-[inset_0_0_0_1px_rgba(245,158,11,0.08)]",
    error: "border-red-500/30 bg-red-500/12 text-red-300 shadow-[inset_0_0_0_1px_rgba(239,68,68,0.08)]",
    unknown: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
    idle: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
  };

  const dotStyles = {
    running: "bg-emerald-300",
    pending: "bg-amber-300",
    error: "bg-red-300",
    unknown: "bg-zinc-300",
    idle: "bg-zinc-500",
  };

  const labels = {
    running: "En ligne",
    pending: "En attente",
    error: "En erreur",
    unknown: "Inconnu",
    idle: "Non déployé",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] ${styles[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotStyles[status]}`} />
      {labels[status]}
    </span>
  );
}
