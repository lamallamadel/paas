"use client";

import { useCallback, useEffect, useState } from "react";
import type { OperationsListPayload } from "@/lib/control-plane-client";

type OperationStatus = "all" | "accepted" | "running" | "succeeded" | "failed";

export function OperationsHistoryView() {
  const [payload, setPayload] = useState<OperationsListPayload | null>(null);
  const [status, setStatus] = useState<OperationStatus>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (nextStatus: OperationStatus = status) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (nextStatus !== "all") params.set("status", nextStatus);
      const response = await fetch(`/api/operations?${params.toString()}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to load operations");
      setPayload(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load operations");
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    refresh(status);
    const timer = window.setInterval(() => refresh(status), 10_000);
    return () => window.clearInterval(timer);
  }, [refresh, status]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[var(--color-text-muted)]">Control-plane</p>
            <h1 className="mt-1 text-2xl font-semibold">Recent operations</h1>
            <p className="mt-2 text-sm text-[var(--color-text-muted)]">
              Durable operation history from the PaaS control-plane.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value as OperationStatus)}
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm"
            >
              <option value="all">All statuses</option>
              <option value="accepted">Accepted</option>
              <option value="running">Running</option>
              <option value="succeeded">Succeeded</option>
              <option value="failed">Failed</option>
            </select>
            <button
              onClick={() => refresh(status)}
              className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm hover:bg-[var(--color-bg)]"
            >
              Refresh
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-sm)]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">Operations</h2>
          <span className="text-xs text-[var(--color-text-muted)]">
            {loading ? "Loading..." : `${payload?.count ?? 0}/${payload?.total ?? 0}`}
          </span>
        </div>

        {!loading && (!payload || payload.operations.length === 0) && (
          <p className="text-sm text-[var(--color-text-muted)]">No operations found.</p>
        )}

        <div className="space-y-3">
          {(payload?.operations ?? []).map((operation) => (
            <OperationRow key={operation.operationId} operation={operation} />
          ))}
        </div>
      </div>
    </div>
  );
}

function OperationRow({
  operation,
}: {
  operation: OperationsListPayload["operations"][number];
}) {
  const status = operation.status || "unknown";
  const statusClass =
    status === "succeeded"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
      : status === "failed"
        ? "border-red-500/30 bg-red-500/10 text-red-200"
        : "border-sky-500/30 bg-sky-500/10 text-sky-200";

  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="font-mono text-xs text-[var(--color-text-muted)]">{operation.operationId}</div>
          <div className="mt-1 font-medium">{operation.type}</div>
          <div className="mt-1 text-xs text-[var(--color-text-muted)]">
            created {operation.createdAt || "—"} · updated {operation.updatedAt || "—"}
          </div>
        </div>
        <span className={`rounded-full border px-2 py-1 text-xs ${statusClass}`}>{status}</span>
      </div>

      {operation.error && (
        <div className="mt-3 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs text-red-300">
          {operation.error}
        </div>
      )}
    </div>
  );
}
