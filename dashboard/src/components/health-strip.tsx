"use client";

import { useEffect, useState } from "react";

type ModuleStatus = "ok" | "warn" | "error" | "loading";

const modules = [
  { name: "database", endpoint: "/api/platform/database" },
  { name: "cache", endpoint: "/api/platform/cache" },
  { name: "storage", endpoint: "/api/platform/storage" },
  { name: "edge", endpoint: "/api/platform/edge" },
  { name: "observability", endpoint: "/api/platform/observability" },
] as const;

const dotColors: Record<ModuleStatus, string> = {
  ok: "bg-emerald-400",
  warn: "bg-amber-400",
  error: "bg-red-400",
  loading: "bg-zinc-500 animate-pulse",
};

export function HealthStrip() {
  const [statuses, setStatuses] = useState<Record<string, ModuleStatus>>(
    Object.fromEntries(modules.map((m) => [m.name, "loading"]))
  );

  useEffect(() => {
    let active = true;

    const load = async () => {
      const results = await Promise.all(
        modules.map(async (mod) => {
          try {
            const res = await fetch(mod.endpoint, { cache: "no-store" });
            const data = await res.json();
            if (!res.ok) return { name: mod.name, status: "error" as ModuleStatus };
            return { name: mod.name, status: (data?.status as ModuleStatus) ?? "error" };
          } catch {
            return { name: mod.name, status: "error" as ModuleStatus };
          }
        })
      );
      if (active) {
        setStatuses(Object.fromEntries(results.map((r) => [r.name, r.status])));
      }
    };

    load();
    const timer = window.setInterval(load, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="flex items-center gap-3">
      {modules.map((mod) => (
        <div key={mod.name} className="flex items-center gap-1.5">
          <span className={`h-2.5 w-2.5 rounded-full ${dotColors[statuses[mod.name]]}`} />
          <span className="text-xs text-[var(--color-text-muted)] capitalize">{mod.name}</span>
        </div>
      ))}
    </div>
  );
}
