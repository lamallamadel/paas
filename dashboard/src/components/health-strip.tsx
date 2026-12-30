"use client";

import { PLATFORM_MODULES, type PlatformStatus } from "@/lib/platform";
import { usePlatform } from "@/lib/use-platform";

export const MODULE_STATUS: Record<PlatformStatus, { label: string; dot: string }> = {
  ok: { label: "En ligne", dot: "bg-emerald-400" },
  warn: { label: "Dégradé", dot: "bg-amber-400" },
  error: { label: "En panne", dot: "bg-red-400" },
  unknown: { label: "Inconnu", dot: "bg-zinc-400" },
};

export function HealthStrip() {
  const { modules } = usePlatform();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {PLATFORM_MODULES.map(({ name, label }) => {
        const entry = modules[name];
        const status = entry && MODULE_STATUS[entry.status];
        return (
          <div key={name} className="flex items-center gap-1.5" title={status?.label ?? "Vérification…"}>
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 rounded-full ${status?.dot ?? "bg-zinc-500 animate-pulse"}`}
            />
            <span className="text-xs text-[var(--color-text-muted)]">
              {label}
              <span className="sr-only"> : {status?.label ?? "vérification"}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}
