"use client";

import { useEffect, useState } from "react";
import { extractOperationSummary, type OperationSummaryInfo } from "@/lib/operation-result";

export function OperationSummary({ operation }: { operation: OperationSummaryInfo | null }) {
  const [current, setCurrent] = useState<OperationSummaryInfo | null>(operation);

  useEffect(() => {
    setCurrent(operation);
  }, [operation]);

  useEffect(() => {
    if (!current?.operationId) return;

    const status = current.operationStatus || "unknown";
    if (!["accepted", "running"].includes(status)) return;

    let cancelled = false;

    const poll = async () => {
      try {
        const response = await fetch(`/api/operations/${current.operationId}`, { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        const next = extractOperationSummary(data);
        if (!cancelled && next) {
          setCurrent(next);
        }
      } catch {
        // Keep the last visible operation state.
      }
    };

    poll();
    const timer = window.setInterval(poll, 2_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [current?.operationId, current?.operationStatus]);

  if (!current) return null;

  const status = current.operationStatus || "unknown";
  const statusClass =
    status === "succeeded"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
      : status === "failed"
        ? "border-red-500/30 bg-red-500/10 text-red-200"
        : "border-sky-500/30 bg-sky-500/10 text-sky-200";

  return (
    <div className={`rounded-xl border px-3 py-2 text-xs ${statusClass}`}>
      <div className="font-medium">Durable operation</div>
      <div className="mt-1 font-mono text-[11px] text-[var(--color-text-muted)]">
        {current.operationId}
      </div>
      <div className="mt-1">
        {(current.operationType || "operation")} · {status}
      </div>
    </div>
  );
}
