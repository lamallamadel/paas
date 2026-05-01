"use client";

import { useState } from "react";
import {
  extractOperationSummary,
  isPendingOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { OperationSummary } from "./operation-summary";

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
  const [lastModule, setLastModule] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);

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
    setLastModule(name);
    setError(null);
    setLastOperation(null);

    try {
      const response = await fetch("/api/platform/actions/restart", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name }),
      });

      const data = await response.json();
      const operation = extractOperationSummary(data);

      if (!response.ok) {
        throw new Error(data?.detail || data?.error || "restart failed");
      }

      if (operation && isPendingOperation(operation)) {
        setLastOperation(operation);
        return;
      }

      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "restart failed");
    } finally {
      setPendingModule(null);
    }
  }

  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-sm)]">
      <div className="mb-3">
        <div className="text-[11px] uppercase tracking-[0.16em] text-[var(--color-text-muted)]">Response guidance</div>
        <h2 className="mt-1 text-lg font-semibold">Operator Guidance</h2>
      </div>

      <OperationSummary
        operation={lastOperation}
        action="restart"
        target={lastModule || "platform module"}
        requesting={pendingModule !== null}
        error={error}
        onSucceeded={() => window.location.reload()}
        onFailed={(operation) => {
          setError(operation.error || operation.operationSummary || "restart failed");
        }}
      />

      {error && (
        <div className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="space-y-2 text-sm">
        {insights.map((i, idx) => (
          <div
            key={`${i.moduleName ?? "info"}-${idx}`}
            className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
              i.level === "critical"
                ? "border-red-500/25 bg-red-500/10 text-red-300"
                : i.level === "warn"
                  ? "border-amber-500/25 bg-amber-500/10 text-amber-300"
                  : "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                i.level === "critical"
                  ? "bg-red-300"
                  : i.level === "warn"
                    ? "bg-amber-300"
                    : "bg-emerald-300"
              }`} />
              <span>{i.message}</span>
            </div>

            {i.moduleName && i.actionLabel && (
              <button
                type="button"
                onClick={() => handleRestart(i.moduleName!)}
                disabled={pendingModule !== null}
                className="shrink-0 rounded-full border border-current/30 bg-black/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] disabled:opacity-50"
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
