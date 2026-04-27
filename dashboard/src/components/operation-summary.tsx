import type { OperationSummaryInfo } from "@/lib/operation-result";

export function OperationSummary({ operation }: { operation: OperationSummaryInfo | null }) {
  if (!operation) return null;

  const status = operation.operationStatus || "unknown";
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
        {operation.operationId}
      </div>
      <div className="mt-1">
        {(operation.operationType || "operation")} · {status}
      </div>
    </div>
  );
}
