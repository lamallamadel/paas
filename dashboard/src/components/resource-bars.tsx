"use client";

interface ResourceBarsProps {
  resources: {
    requests: Record<string, string>;
    limits: Record<string, string>;
  };
  actual: { cpu: string; memory: string };
}

function parseCpu(value: string): number {
  if (!value) return 0;
  if (value.endsWith("m")) return parseFloat(value);
  if (value.endsWith("n")) return parseFloat(value) / 1_000_000;
  return parseFloat(value) * 1000;
}

function parseMemoryMi(value: string): number {
  if (!value) return 0;
  if (value.endsWith("Mi")) return parseFloat(value);
  if (value.endsWith("Gi")) return parseFloat(value) * 1024;
  if (value.endsWith("Ki")) return parseFloat(value) / 1024;
  if (value.endsWith("M")) return (parseFloat(value) * 1_000_000) / (1024 * 1024);
  if (value.endsWith("G")) return (parseFloat(value) * 1_000_000_000) / (1024 * 1024);
  return parseFloat(value) / (1024 * 1024);
}

export function ResourceBars({ resources, actual }: ResourceBarsProps) {
  const cpuActual = parseCpu(actual.cpu);
  const cpuRequest = parseCpu(resources.requests?.cpu || "");
  const cpuLimit = parseCpu(resources.limits?.cpu || "");
  const memActual = parseMemoryMi(actual.memory);
  const memRequest = parseMemoryMi(resources.requests?.memory || "");
  const memLimit = parseMemoryMi(resources.limits?.memory || "");

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--color-border)]">
        <h3 className="text-sm font-medium">Resource Allocation</h3>
        <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
          Actual usage vs requested vs limits
        </p>
      </div>
      <div className="p-4 space-y-5">
        <ResourceBar
          label="CPU"
          actual={cpuActual}
          request={cpuRequest}
          limit={cpuLimit}
          unit="m"
          formatValue={(v) => `${Math.round(v)}m`}
        />
        <ResourceBar
          label="Memory"
          actual={memActual}
          request={memRequest}
          limit={memLimit}
          unit="Mi"
          formatValue={(v) => `${Math.round(v)}Mi`}
        />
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
  actual: number;
  request: number;
  limit: number;
  unit: string;
  formatValue: (v: number) => string;
}) {
  const maxVal = Math.max(actual, request, limit, 1);
  const actualPct = (actual / maxVal) * 100;
  const requestPct = (request / maxVal) * 100;
  const limitPct = (limit / maxVal) * 100;

  const ratio = limit > 0 ? actual / limit : 0;
  const barColor =
    ratio > 0.9 ? "bg-red-500" : ratio > 0.7 ? "bg-amber-500" : "bg-emerald-500";

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium">{label}</span>
        <div className="flex gap-4 text-xs text-[var(--color-text-muted)]">
          <span>
            Actual: <span className="font-mono text-[var(--color-text)]">{formatValue(actual)}</span>
          </span>
          {request > 0 && (
            <span>
              Request: <span className="font-mono">{formatValue(request)}</span>
            </span>
          )}
          {limit > 0 && (
            <span>
              Limit: <span className="font-mono">{formatValue(limit)}</span>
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
            title={`Request: ${formatValue(request)}`}
          />
        )}
        {/* Limit marker */}
        {limit > 0 && (
          <div
            className="absolute inset-y-0 w-0.5 bg-red-400/60"
            style={{ left: `${Math.min(limitPct, 100)}%` }}
            title={`Limit: ${formatValue(limit)}`}
          />
        )}
      </div>
      <div className="flex gap-4 mt-1.5 text-[10px] text-[var(--color-text-muted)]">
        <span className="flex items-center gap-1">
          <span className={`inline-block w-2 h-2 rounded-sm ${barColor}`} /> Actual
        </span>
        {request > 0 && (
          <span className="flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-sm bg-blue-400/60" /> Request
          </span>
        )}
        {limit > 0 && (
          <span className="flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-sm bg-red-400/60" /> Limit
          </span>
        )}
      </div>
    </div>
  );
}
