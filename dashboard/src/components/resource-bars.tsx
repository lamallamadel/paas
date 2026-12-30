"use client";

import { formatQuantity, parseQuantity, type Metric } from "@/lib/diagnostics";
import type { AppMetricsPayload } from "@/lib/types";
import { panel } from "./detail";

export function ResourceBars({ metrics }: { metrics: AppMetricsPayload }) {
  // Requests and limits are those of one pod, and the usage is the sum of all pods.
  const pods = Math.max(metrics.pods.length, 1);
  const bar = (metric: Metric, label: string) => (
    <ResourceBar
      label={label}
      actual={metrics.pods.length > 0 ? parseQuantity(metric, metrics.totals[metric]) : null}
      request={(parseQuantity(metric, metrics.resources?.requests?.[metric]) ?? 0) * pods}
      limit={(parseQuantity(metric, metrics.resources?.limits?.[metric]) ?? 0) * pods}
      formatValue={(value) => formatQuantity(metric, value)}
    />
  );

  return (
    <div className={`overflow-hidden ${panel}`}>
      <div className="border-b border-[var(--color-border)] px-4 py-3">
        <h3 className="text-sm font-medium">Ressources attribuées</h3>
        <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">Consommation, réservation et limite, pour l’ensemble des pods</p>
      </div>
      <div className="space-y-5 p-4">
        {bar("cpu", "CPU")}
        {bar("memory", "Mémoire")}
      </div>
    </div>
  );
}

function ResourceBar({
  label,
  actual,
  request,
  limit,
  formatValue,
}: {
  label: string;
  actual: number | null;
  request: number;
  limit: number;
  formatValue: (v: number) => string;
}) {
  const maxVal = Math.max(actual ?? 0, request, limit) || 1;
  const actualPct = ((actual ?? 0) / maxVal) * 100;
  const requestPct = (request / maxVal) * 100;
  const limitPct = (limit / maxVal) * 100;

  const ratio = limit > 0 ? (actual ?? 0) / limit : 0;
  const barColor =
    ratio > 0.9 ? "bg-red-500" : ratio > 0.7 ? "bg-amber-500" : "bg-emerald-500";

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <div className="flex gap-4 text-xs text-[var(--color-text-muted)]">
          <span>
            Utilisé : <span className="font-mono text-[var(--color-text)]">{actual === null ? "—" : formatValue(actual)}</span>
          </span>
          {request > 0 && (
            <span>
              Réservé : <span className="font-mono">{formatValue(request)}</span>
            </span>
          )}
          {limit > 0 && (
            <span>
              Limite : <span className="font-mono">{formatValue(limit)}</span>
            </span>
          )}
        </div>
      </div>
      <div className="relative h-6 rounded bg-[var(--color-bg)] overflow-hidden">
        {/* Actual usage bar */}
        <div
          className={`absolute inset-y-0 left-0 rounded ${barColor} transition-all duration-500`}
          style={{ width: `${Math.min(actualPct, 100)}%` }}
        />
        {/* Request marker */}
        {request > 0 && (
          <div
            className="absolute inset-y-0 w-0.5 bg-blue-400/60"
            style={{ left: `${Math.min(requestPct, 100)}%` }}
            title={`Réservé : ${formatValue(request)}`}
          />
        )}
        {/* Limit marker */}
        {limit > 0 && (
          <div
            className="absolute inset-y-0 w-0.5 bg-red-400/60"
            style={{ left: `${Math.min(limitPct, 100)}%` }}
            title={`Limite : ${formatValue(limit)}`}
          />
        )}
      </div>
      <div className="flex gap-4 mt-1.5 text-[10px] text-[var(--color-text-muted)]">
        <span className="flex items-center gap-1">
          <span className={`inline-block w-2 h-2 rounded-sm ${barColor}`} /> Utilisé
        </span>
        {request > 0 && (
          <span className="flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-sm bg-blue-400/60" /> Réservé
          </span>
        )}
        {limit > 0 && (
          <span className="flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-sm bg-red-400/60" /> Limite
          </span>
        )}
      </div>
    </div>
  );
}
