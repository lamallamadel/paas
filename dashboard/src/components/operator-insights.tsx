"use client";

import { useState } from "react";

type ModuleStatus = "ok" | "warn" | "error";

type Insight = {
  level: "info" | "warn" | "critical";
  moduleName?: string;
  message: string;
  actionLabel?: string;
};

export function OperatorInsights({
  modules,
}: {
  modules: Array<{ name: string; status?: ModuleStatus }>;
}) {
  const [pendingModule, setPendingModule] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const insights: Insight[] = [];

  modules.forEach((m) => {
    if (m.status === "error") {
      insights.push({
        level: "critical",
        moduleName: m.name,
        message: `${m.name} is failing → immediate investigation required`,
        actionLabel: "restart",
      });
    } else if (m.status === "warn") {
      insights.push({
        level: "warn",
        moduleName: m.name,
        message: `${m.name} is degraded → check workload health`,
        actionLabel: "restart",
      });
    }
  });

  if (insights.length === 0) {
    insights.push({
      level: "info",
      message: "Platform operating normally",
    });
  }

  async function handleRestart(name: string) {
    setPendingModule(name);
    setError(null);

    try {
      const response = await fetch("/api/platform/actions/restart", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.detail || data?.error || "restart failed");
      }

      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "restart failed");
    } finally {
      setPendingModule(null);
    }
  }

  return (
    <div className="rounded-xl border p-5 bg-[var(--color-surface)]">
      <h2 className="text-lg font-semibold mb-3">Operator Guidance</h2>

      {error && (
        <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
          {error}
        </div>
      )}

      <div className="space-y-2 text-sm">
        {insights.map((i, idx) => (
          <div
            key={`${i.moduleName ?? "info"}-${idx}`}
            className={`flex items-center justify-between gap-3 rounded p-3 ${
              i.level === "critical"
                ? "bg-red-500/10 text-red-400"
                : i.level === "warn"
                ? "bg-amber-500/10 text-amber-300"
                : "bg-emerald-500/10 text-emerald-400"
            }`}
          >
            <span>{i.message}</span>

            {i.moduleName && i.actionLabel && (
              <button
                type="button"
                onClick={() => handleRestart(i.moduleName!)}
                disabled={pendingModule !== null}
                className="shrink-0 rounded border border-current px-2 py-1 text-xs disabled:opacity-50"
              >
                {pendingModule === i.moduleName ? "restarting..." : i.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
