"use client";

import { useCallback, useRef, useState } from "react";

export interface SeriesData {
  metric: string;
  values: [number, string][];
}

interface MetricsChartProps {
  series: SeriesData[];
  height?: number;
  formatValue?: (metric: string, value: number) => string;
  colors?: Record<string, string>;
}

const DEFAULT_COLORS: Record<string, string> = {
  cpu: "#10b981",
  memory: "#6366f1",
  network_rx: "#06b6d4",
  network_tx: "#f59e0b",
  restarts: "#ef4444",
};

const LABELS: Record<string, string> = {
  cpu: "CPU",
  memory: "Memory",
  network_rx: "Net In",
  network_tx: "Net Out",
  restarts: "Restarts",
};

function defaultFormat(metric: string, value: number): string {
  if (metric === "memory") {
    if (value > 1_073_741_824) return `${(value / 1_073_741_824).toFixed(1)}Gi`;
    if (value > 1_048_576) return `${(value / 1_048_576).toFixed(0)}Mi`;
    return `${(value / 1024).toFixed(0)}Ki`;
  }
  if (metric === "cpu") {
    if (value < 0.001) return `${(value * 1_000_000).toFixed(0)}n`;
    if (value < 1) return `${(value * 1000).toFixed(0)}m`;
    return value.toFixed(2);
  }
  if (metric.startsWith("network")) {
    if (value > 1_000_000) return `${(value / 1_000_000).toFixed(1)}MB/s`;
    if (value > 1000) return `${(value / 1000).toFixed(1)}KB/s`;
    return `${value.toFixed(0)}B/s`;
  }
  return value.toFixed(0);
}

export function MetricsChart({
  series,
  height = 200,
  formatValue = defaultFormat,
  colors = DEFAULT_COLORS,
}: MetricsChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    metric: string;
    value: number;
    time: Date;
  } | null>(null);

  const padding = { top: 8, right: 12, bottom: 24, left: 56 };
  const chartWidth = 600;
  const innerW = chartWidth - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;

  // Compute time range across all series
  let tMin = Infinity;
  let tMax = -Infinity;
  for (const s of series) {
    for (const [ts] of s.values) {
      if (ts < tMin) tMin = ts;
      if (ts > tMax) tMax = ts;
    }
  }
  if (tMin === Infinity) tMin = tMax = Date.now() / 1000;
  const tRange = tMax - tMin || 1;

  // Build paths per series
  const paths = series.map((s) => {
    let vMax = 0;
    for (const [, v] of s.values) {
      const n = parseFloat(v);
      if (n > vMax) vMax = n;
    }
    vMax = vMax || 1;

    const points = s.values.map(([ts, v]) => {
      const x = padding.left + ((ts - tMin) / tRange) * innerW;
      const y = padding.top + innerH - (parseFloat(v) / vMax) * innerH;
      return { x, y, ts, val: parseFloat(v) };
    });

    const d = points
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");

    return { metric: s.metric, d, points, vMax, color: colors[s.metric] || "#8b5cf6" };
  });

  // Time axis labels
  const timeLabels: { x: number; label: string }[] = [];
  const labelCount = 5;
  for (let i = 0; i <= labelCount; i++) {
    const ts = tMin + (tRange * i) / labelCount;
    const date = new Date(ts * 1000);
    const x = padding.left + (i / labelCount) * innerW;
    const hh = date.getHours().toString().padStart(2, "0");
    const mm = date.getMinutes().toString().padStart(2, "0");
    timeLabels.push({ x, label: `${hh}:${mm}` });
  }

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      const svg = svgRef.current;
      if (!svg || paths.length === 0) return;
      const rect = svg.getBoundingClientRect();
      const scaleX = chartWidth / rect.width;
      const mouseX = (e.clientX - rect.left) * scaleX;

      let closest: typeof tooltip = null;
      let minDist = Infinity;

      for (const path of paths) {
        for (const pt of path.points) {
          const dist = Math.abs(pt.x - mouseX);
          if (dist < minDist) {
            minDist = dist;
            closest = {
              x: pt.x,
              y: pt.y,
              metric: path.metric,
              value: pt.val,
              time: new Date(pt.ts * 1000),
            };
          }
        }
      }

      if (closest && minDist < innerW / 20) {
        setTooltip(closest);
      } else {
        setTooltip(null);
      }
    },
    [paths, innerW, chartWidth]
  );

  if (series.length === 0 || series.every((s) => s.values.length === 0)) {
    return (
      <div
        className="flex items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-text-muted)]"
        style={{ height }}
      >
        No metrics data available
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
      {/* Legend */}
      <div className="px-4 py-2 border-b border-[var(--color-border)] flex items-center gap-4 flex-wrap">
        {paths.map((p) => (
          <span key={p.metric} className="flex items-center gap-1.5 text-xs">
            <span
              className="inline-block w-2.5 h-0.5 rounded-full"
              style={{ backgroundColor: p.color }}
            />
            {LABELS[p.metric] || p.metric}
          </span>
        ))}
      </div>

      {/* Chart */}
      <div className="p-2">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${chartWidth} ${height}`}
          className="w-full"
          style={{ height }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setTooltip(null)}
        >
          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padding.top + innerH * (1 - frac);
            return (
              <line
                key={frac}
                x1={padding.left}
                y1={y}
                x2={padding.left + innerW}
                y2={y}
                stroke="var(--color-border)"
                strokeWidth={0.5}
                strokeDasharray={frac === 0 ? "none" : "4,4"}
              />
            );
          })}

          {/* Y-axis labels (for first series) */}
          {paths.length > 0 &&
            [0, 0.5, 1].map((frac) => {
              const y = padding.top + innerH * (1 - frac);
              const val = paths[0].vMax * frac;
              return (
                <text
                  key={frac}
                  x={padding.left - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="var(--color-text-muted)"
                  fontSize={9}
                  fontFamily="monospace"
                >
                  {formatValue(paths[0].metric, val)}
                </text>
              );
            })}

          {/* X-axis labels */}
          {timeLabels.map((tl, i) => (
            <text
              key={i}
              x={tl.x}
              y={height - 4}
              textAnchor="middle"
              fill="var(--color-text-muted)"
              fontSize={9}
              fontFamily="monospace"
            >
              {tl.label}
            </text>
          ))}

          {/* Data lines */}
          {paths.map((p) => (
            <path
              key={p.metric}
              d={p.d}
              fill="none"
              stroke={p.color}
              strokeWidth={1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}

          {/* Tooltip crosshair + dot */}
          {tooltip && (
            <>
              <line
                x1={tooltip.x}
                y1={padding.top}
                x2={tooltip.x}
                y2={padding.top + innerH}
                stroke="var(--color-text-muted)"
                strokeWidth={0.5}
                strokeDasharray="3,3"
              />
              <circle
                cx={tooltip.x}
                cy={tooltip.y}
                r={3}
                fill={colors[tooltip.metric] || "#8b5cf6"}
                stroke="var(--color-surface)"
                strokeWidth={1.5}
              />
            </>
          )}
        </svg>

        {/* Tooltip overlay */}
        {tooltip && (
          <div className="px-4 pb-1 text-xs text-[var(--color-text-muted)] font-mono">
            {LABELS[tooltip.metric] || tooltip.metric}:{" "}
            <span className="text-[var(--color-text)]">
              {formatValue(tooltip.metric, tooltip.value)}
            </span>
            {" at "}
            {tooltip.time.toLocaleTimeString()}
          </div>
        )}
      </div>
    </div>
  );
}
