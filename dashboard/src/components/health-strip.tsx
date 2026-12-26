"use client";

import { useEffect, useState } from "react";
import { StatusText, type StatusTone } from "./status-text";

type ModuleStatus = "ok" | "warn" | "error" | "loading";

const modules = [
  { name: "database", label: "Bases de données" },
  { name: "cache", label: "Cache" },
  { name: "storage", label: "Stockage" },
  { name: "edge", label: "Entrée réseau" },
  { name: "observability", label: "Observabilité" },
] as const;

const display: Record<ModuleStatus, { tone: StatusTone; label: string }> = {
  ok: { tone: "ok", label: "En ligne" },
  warn: { tone: "attention", label: "Dégradé" },
  error: { tone: "error", label: "Indisponible" },
  loading: { tone: "unknown", label: "Vérification…" },
};

export function HealthStrip() {
  const [statuses, setStatuses] = useState<Record<string, ModuleStatus>>({});

  useEffect(() => {
    let active = true;

    const load = async () => {
      const results = await Promise.all(
        modules.map(async ({ name }) => {
          try {
            const res = await fetch(`/api/platform/${name}`, { cache: "no-store" });
            const data = await res.json();
            const status: ModuleStatus = res.ok && data?.status in display ? data.status : "error";
            return [name, status] as const;
          } catch {
            return [name, "error"] as const;
          }
        })
      );
      if (active) setStatuses(Object.fromEntries(results));
    };

    load();
    const timer = window.setInterval(load, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <ul className="divide-y divide-[var(--color-border)]">
      {modules.map(({ name, label }) => {
        const status = display[statuses[name] ?? "loading"];
        return (
          <li key={name} className="flex items-center justify-between gap-4 py-3">
            <span className="text-sm">{label}</span>
            <StatusText tone={status.tone}>{status.label}</StatusText>
          </li>
        );
      })}
    </ul>
  );
}
