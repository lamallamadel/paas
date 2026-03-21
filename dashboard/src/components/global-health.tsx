"use client";

import { useEffect, useMemo, useState } from "react";
import { computePriority } from "@/lib/priority-engine";
import { OperatorInsights } from "./operator-insights";

type ModuleStatus = "ok" | "warn" | "error";
type ModuleName = "database" | "cache" | "storage" | "edge" | "observability";

type ModuleProbe = {
  name: ModuleName;
  endpoint: string;
};

type ModuleResult = {
  name: ModuleName;
  status?: ModuleStatus;
  error?: string;
};

const probes: ModuleProbe[] = [
  { name: "database", endpoint: "/api/platform/database" },
  { name: "cache", endpoint: "/api/platform/cache" },
  { name: "storage", endpoint: "/api/platform/storage" },
  { name: "edge", endpoint: "/api/platform/edge" },
  { name: "observability", endpoint: "/api/platform/observability" },
];

export function GlobalHealth() {
  const [modules, setModules] = useState<ModuleResult[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const results = await Promise.all(
          probes.map(async (probe) => {
            try {
              const response = await fetch(probe.endpoint, { cache: "no-store" });
              const data = await response.json();
              if (!response.ok) {
                return {
                  name: probe.name,
                  status: "error" as ModuleStatus,
                  error: data?.detail || data?.error || "request failed",
                };
              }
              return {
                name: probe.name,
                status: (data?.status as ModuleStatus | undefined) ?? "error",
              };
            } catch (err) {
              return {
                name: probe.name,
                status: "error" as ModuleStatus,
                error: err instanceof Error ? err.message : "request failed",
              };
            }
          })
        );

        if (active) {
          setModules(results);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    load();
    const timer = window.setInterval(load, 15000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  
const prioritized = useMemo(() => computePriority(modules), [modules]);

const counts = useMemo(

    () => ({
      ok: modules.filter((m) => m.status === "ok").length,
      warn: modules.filter((m) => m.status === "warn").length,
      error: modules.filter((m) => m.status === "error").length,
    }),
    [modules]
  );

  const globalStatus: ModuleStatus =
    counts.error > 0 ? "error" : counts.warn > 0 ? "warn" : "ok";

  const tone =
    globalStatus === "ok"
      ? "border-emerald-500/30 text-emerald-400"
      : globalStatus === "warn"
      ? "border-amber-500/30 text-amber-300"
      : "border-red-500/30 text-red-400";

  return (
    <div className={`rounded-xl border ${tone} bg-[var(--color-surface)] p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Global Platform Health</h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {loading ? "Loading module health..." : "Aggregated from federated platform probes."}
          </p>
        </div>
        <span className="rounded-full border px-3 py-1 text-xs uppercase">
          {globalStatus}
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Metric label="OK" value={counts.ok} />
        <Metric label="WARN" value={counts.warn} />
        <Metric label="ERROR" value={counts.error} />
      </div>

      <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-5">
        {prioritized.map((module) => (
          <div
            key={module.name}
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-3"
          >
            <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
              {module.name}
            </div>
            <div className="mt-2 text-sm font-medium">{module.status ?? "unknown"}</div>
            {module.error && (
              <div className="mt-1 text-xs text-[var(--color-text-muted)] truncate">
                {module.error}
              </div>
            )}
          </div>
        ))}
      
      </div>

      <div className="mt-6">
        <OperatorInsights modules={modules} />
      </div>

    </div>

  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
      <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
        {label}
      </div>
      <div className="mt-2 text-2xl font-semibold">{value}
      </div>

      

    </div>

  );
}
